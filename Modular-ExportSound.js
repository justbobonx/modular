
function exportSound() {
  // Find the MasterOut module
  const masterOut = modules.find(mod => mod.modType === 'masterout');
  if (!masterOut) {
    console.warn('No MasterOut module found');
    const originalLabel = exportSoundButton.innerHTML;
    exportSoundButton.innerHTML = 'No MasterOut Found';
    exportSoundButton.classList.add('copied');
    setTimeout(() => {
      exportSoundButton.innerHTML = originalLabel;
      exportSoundButton.classList.remove('copied');
    }, 1500);
    return;
  }

  // Map to store module connections and depths: Map<moduleId, { ins: [{source, destination}], depth: number }>
  const pathMap = new Map();

  // Trace backwards to build pathMap
  function traceModule(module, depth = 0, visited = new Set()) {
    if (visited.has(module.id)) return;
    visited.add(module.id);

    const inputConnections = [];
    for (const [sourceId, destinations] of connections) {
      const sourceModuleId = parseInt(sourceId.split(':')[0]);
      destinations.forEach(dest => {
        const targetModuleId = parseInt(dest.split(':')[0]);
        if (targetModuleId === module.id) {
          inputConnections.push({ source: sourceId, destination: dest });
        }
      });
    }

    pathMap.set(module.id, { ins: inputConnections, depth });

    inputConnections.forEach(({ source }) => {
      const sourceModuleId = parseInt(source.split(':')[0]);
      const sourceModule = modules.find(mod => mod.id === sourceModuleId);
      if (sourceModule) {
        traceModule(sourceModule, depth + 1, visited);
      }
    });
  }

  traceModule(masterOut);

  // Generate JavaScript code
  let output = '// Generated Audio Node Network\n';
  output += 'const audioCtx = new (window.AudioContext || window.webkitAudioContext)();\n\n';

  // Object to store node variable names: { moduleId: { nodeName: varName } }
  const nodeVars = {};
  const createdNodes = new Set();

  // Helper to get or assign a unique variable name for a node
  function getNodeVar(moduleId, nodeName, nodeType, param = '') {
    if (!nodeVars[moduleId]) nodeVars[moduleId] = {};
    if (!nodeVars[moduleId][nodeName]) {
      let varName = param ? `${param}_${nodeType}_${moduleId}` : `${nodeType}_${moduleId}`;
      let suffix = '';
      let counter = 1;
      while (createdNodes.has(varName + suffix)) {
        suffix = `_${counter++}`;
      }
      varName += suffix;
      nodeVars[moduleId][nodeName] = varName;
      createdNodes.add(varName);
    }
    return nodeVars[moduleId][nodeName];
  }

  // Helper to get serialized data
  function getSerialized(module) {
    const serialized = module.serialize();
    return serialized;
  }

  // Map of parameters that have sliders (and thus parameterNodes)
  const paramSliders = {
    oscillator: ['frequency', 'detune', 'level'],
    sequencer: ['tempo', 'gatet', 'glide'],
    adsr: ['attack', 'decay', 'sustain', 'release'],
    whitenoise: ['level'],
    gain: ['gain'],
    filter: ['frequency', 'q'],
    distortion: ['drive', 'mix']
  };

  // Helper to check if a parameter has an incoming connection
  function hasIncomingConnection(moduleId, param) {
    const sumDest = `${moduleId}:${param}:sum`;
    const modDest = `${moduleId}:${param}:mod`;
    return Array.from(connections.values()).some(dests => 
      dests.includes(sumDest) || dests.includes(modDest)
    );
  }

  // Loop through modules to create nodes
  modules.forEach(module => {
    const serialized = getSerialized(module);
    output += `// Module ${module.id}: ${module.modType}\n`;
    switch (module.modType) {
      case 'masterout':
        const masterVar = getNodeVar(module.id, 'node', 'gain');
        output += `const ${masterVar} = audioCtx.createGain();\n`;
        output += `${masterVar}.gain.value = ${serialized.gain || 0.5};\n`;
        output += `${masterVar}.connect(audioCtx.destination);\n`;
        break;
      case 'visualizer':
        const visVar = getNodeVar(module.id, 'analyser', 'analyser');
        output += `const ${visVar} = audioCtx.createAnalyser();\n`;
        output += `${visVar}.fftSize = 2048;\n`;
        break;
      case 'keyboard':
        const keyDetuneVar = getNodeVar(module.id, 'detuneNode', 'constant');
        output += `const ${keyDetuneVar} = audioCtx.createConstantSource();\n`;
        output += `${keyDetuneVar}.offset.value = 0;\n`; // Default, as activeNote isn't persisted
        output += `${keyDetuneVar}.start();\n`;
        const keyGateVar = getNodeVar(module.id, 'gateNode', 'constant');
        output += `const ${keyGateVar} = audioCtx.createConstantSource();\n`;
        output += `${keyGateVar}.offset.value = 0;\n`;
        output += `${keyGateVar}.start();\n`;
        break;
      case 'sequencer':
        const seqDetuneVar = getNodeVar(module.id, 'detuneNode', 'constant');
        output += `const ${seqDetuneVar} = audioCtx.createConstantSource();\n`;
        output += `${seqDetuneVar}.offset.value = 0;\n`;
        output += `${seqDetuneVar}.start();\n`;
        const seqGateVar = getNodeVar(module.id, 'gateNode', 'constant');
        output += `const ${seqGateVar} = audioCtx.createConstantSource();\n`;
        output += `${seqGateVar}.offset.value = 0;\n`;
        output += `${seqGateVar}.start();\n`;
        const seqInputVar = getNodeVar(module.id, 'inputNode', 'analyser');
        output += `const ${seqInputVar} = audioCtx.createAnalyser();\n`;
        output += `${seqInputVar}.fftSize = 32;\n`;
        const numOctaves = (serialized.octaveEnd || 1) - (serialized.octaveStart || 0);
        for (let octave = 0; octave < numOctaves; octave++) {
          const octaveVar = getNodeVar(module.id, `octaveOutput${octave}`, 'constant');
          output += `const ${octaveVar} = audioCtx.createConstantSource();\n`;
          output += `${octaveVar}.offset.value = 0;\n`;
          output += `${octaveVar}.start();\n`;
          const gateVar = getNodeVar(module.id, `octaveGate${octave}`, 'constant');
          output += `const ${gateVar} = audioCtx.createConstantSource();\n`;
          output += `${gateVar}.offset.value = 0;\n`;
          output += `${gateVar}.start();\n`;
        }
        // Handle sequencer parameter nodes
        (paramSliders[module.modType] || []).filter(param => {
          const sumDest = `${module.id}:${param}:sum`;
          const modDest = `${module.id}:${param}:mod`;
          return Array.from(connections.values()).some(dests => 
            dests.includes(sumDest) || dests.includes(modDest)
          );
        }).forEach(param => {
          const constVar = getNodeVar(module.id, `${param}_constant`, 'constant', param);
          output += `const ${constVar} = audioCtx.createConstantSource();\n`;
          output += `${constVar}.offset.value = ${serialized[param] || 0};\n`;
          output += `${constVar}.start();\n`;
          const gainVar = getNodeVar(module.id, `${param}_gain`, 'gain', param);
          output += `const ${gainVar} = audioCtx.createGain();\n`;
          const isModulated = Array.from(connections.values()).some(dests => 
            dests.includes(`${module.id}:${param}:mod`)
          );
          output += `${gainVar}.gain.value = ${isModulated ? 0 : 1};\n`;
        });
        break;
      case 'adsr':
        const adsrVar = getNodeVar(module.id, 'node', 'adsr');
        output += `// Note: ADSR requires AudioWorklet\n`;
        output += `await audioCtx.audioWorklet.addModule('./Modular-AdsrNode.js');\n`;
        output += `const ${adsrVar} = new AudioWorkletNode(audioCtx, 'adsrProcessor', {\n`;
        output += `  parameterData: {\n`;
        output += `    attack: ${serialized.attack || 0.1},\n`;
        output += `    decay: ${serialized.decay || 0.2},\n`;
        output += `    sustain: ${serialized.sustain || 0.7},\n`;
        output += `    release: ${serialized.release || 0.3}\n`;
        output += `  }\n`;
        output += `});\n`;
        // Handle ADSR parameter nodes
        (paramSliders[module.modType] || []).filter(param => {
          const sumDest = `${module.id}:${param}:sum`;
          const modDest = `${module.id}:${param}:mod`;
          return Array.from(connections.values()).some(dests => 
            dests.includes(sumDest) || dests.includes(modDest)
          );
        }).forEach(param => {
          const constVar = getNodeVar(module.id, `${param}_constant`, 'constant', param);
          output += `const ${constVar} = audioCtx.createConstantSource();\n`;
          output += `${constVar}.offset.value = ${serialized[param] || 0};\n`;
          output += `${constVar}.start();\n`;
          const gainVar = getNodeVar(module.id, `${param}_gain`, 'gain', param);
          output += `const ${gainVar} = audioCtx.createGain();\n`;
          const isModulated = Array.from(connections.values()).some(dests => 
            dests.includes(`${module.id}:${param}:mod`)
          );
          output += `${gainVar}.gain.value = ${isModulated ? 0 : 1};\n`;
        });
        break;
      case 'oscillator':
        const oscVar = getNodeVar(module.id, 'node', 'osc');
        output += `const ${oscVar} = audioCtx.createOscillator();\n`;
        output += `${oscVar}.type = '${serialized.type || 'sine'}';\n`;
        if (hasIncomingConnection(module.id, 'frequency')) {
          output += `${oscVar}.frequency.value = 0;\n`; // Set to 0 if modulated
        } else {
          output += `${oscVar}.frequency.value = ${serialized.frequency || 440};\n`;
        }
        if (hasIncomingConnection(module.id, 'detune')) {
          output += `${oscVar}.detune.value = 0;\n`; // Set to 0 if modulated
        } else {
          output += `${oscVar}.detune.value = ${serialized.detune || 0};\n`;
        }
        output += `${oscVar}.start();\n`;
        const oscLevelVar = getNodeVar(module.id, 'levelNode', 'gain');
        output += `const ${oscLevelVar} = audioCtx.createGain();\n`;
        if (hasIncomingConnection(module.id, 'level')) {
          output += `${oscLevelVar}.gain.value = 0;\n`; // Set to 0 if modulated
        } else {
          output += `${oscLevelVar}.gain.value = ${serialized.level || 1};\n`;
        }
        // Handle parameter nodes
        (paramSliders[module.modType] || []).filter(param => {
          const sumDest = `${module.id}:${param}:sum`;
          const modDest = `${module.id}:${param}:mod`;
          return Array.from(connections.values()).some(dests => 
            dests.includes(sumDest) || dests.includes(modDest)
          );
        }).forEach(param => {
          const constVar = getNodeVar(module.id, `${param}_constant`, 'constant', param);
          output += `const ${constVar} = audioCtx.createConstantSource();\n`;
          output += `${constVar}.offset.value = ${serialized[param] || 0};\n`;
          output += `${constVar}.start();\n`;
          const gainVar = getNodeVar(module.id, `${param}_gain`, 'gain', param);
          output += `const ${gainVar} = audioCtx.createGain();\n`;
          const isModulated = Array.from(connections.values()).some(dests => 
            dests.includes(`${module.id}:${param}:mod`)
          );
          output += `${gainVar}.gain.value = ${isModulated ? 0 : 1};\n`;
        });
        break;
      case 'whitenoise':
        const noiseVar = getNodeVar(module.id, 'node', 'noise');
        output += `const ${noiseVar} = createWhiteNoiseNode(audioCtx, 4);\n`;
        output += `${noiseVar}.start();\n`;
        const noiseGainVar = getNodeVar(module.id, 'gainNode', 'gain');
        output += `const ${noiseGainVar} = audioCtx.createGain();\n`;
        if (hasIncomingConnection(module.id, 'level')) {
          output += `${noiseGainVar}.gain.value = 0;\n`; // Set to 0 if modulated
        } else {
          output += `${noiseGainVar}.gain.value = ${serialized.level || 0.5};\n`;
        }
        // Handle parameter nodes
        (paramSliders[module.modType] || []).filter(param => {
          const sumDest = `${module.id}:${param}:sum`;
          const modDest = `${module.id}:${param}:mod`;
          return Array.from(connections.values()).some(dests => 
            dests.includes(sumDest) || dests.includes(modDest)
          );
        }).forEach(param => {
          const constVar = getNodeVar(module.id, `${param}_constant`, 'constant', param);
          output += `const ${constVar} = audioCtx.createConstantSource();\n`;
          output += `${constVar}.offset.value = ${serialized[param] || 0};\n`;
          output += `${constVar}.start();\n`;
          const gainVar = getNodeVar(module.id, `${param}_gain`, 'gain', param);
          output += `const ${gainVar} = audioCtx.createGain();\n`;
          const isModulated = Array.from(connections.values()).some(dests => 
            dests.includes(`${module.id}:${param}:mod`)
          );
          output += `${gainVar}.gain.value = ${isModulated ? 0 : 1};\n`;
        });
        break;
      case 'gain':
        const gainVar = getNodeVar(module.id, 'node', 'gain');
        output += `const ${gainVar} = audioCtx.createGain();\n`;
        if (hasIncomingConnection(module.id, 'gain')) {
          output += `${gainVar}.gain.value = 0;\n`; // Set to 0 if modulated
        } else {
          output += `${gainVar}.gain.value = ${serialized.gain || 1};\n`;
        }
        // Handle parameter nodes
        (paramSliders[module.modType] || []).filter(param => {
          const sumDest = `${module.id}:${param}:sum`;
          const modDest = `${module.id}:${param}:mod`;
          return Array.from(connections.values()).some(dests => 
            dests.includes(sumDest) || dests.includes(modDest)
          );
        }).forEach(param => {
          const constVar = getNodeVar(module.id, `${param}_constant`, 'constant', param);
          output += `const ${constVar} = audioCtx.createConstantSource();\n`;
          output += `${constVar}.offset.value = ${serialized[param] || 0};\n`;
          output += `${constVar}.start();\n`;
          const gainVar = getNodeVar(module.id, `${param}_gain`, 'gain', param);
          output += `const ${gainVar} = audioCtx.createGain();\n`;
          const isModulated = Array.from(connections.values()).some(dests => 
            dests.includes(`${module.id}:${param}:mod`)
          );
          output += `${gainVar}.gain.value = ${isModulated ? 0 : 1};\n`;
        });
        break;
      case 'filter':
        const filterVar = getNodeVar(module.id, 'node', 'filter');
        output += `const ${filterVar} = audioCtx.createBiquadFilter();\n`;
        output += `${filterVar}.type = '${serialized.type || 'lowpass'}';\n`;
        if (hasIncomingConnection(module.id, 'frequency')) {
          output += `${filterVar}.frequency.value = 0;\n`; // Set to 0 if modulated
        } else {
          output += `${filterVar}.frequency.value = ${serialized.frequency || 1000};\n`;
        }
        if (hasIncomingConnection(module.id, 'q')) {
          output += `${filterVar}.Q.value = 0;\n`; // Set to 0 if modulated
        } else {
          output += `${filterVar}.Q.value = ${serialized.q || 1};\n`;
        }
        // Handle parameter nodes
        (paramSliders[module.modType] || []).filter(param => {
          const sumDest = `${module.id}:${param}:sum`;
          const modDest = `${module.id}:${param}:mod`;
          return Array.from(connections.values()).some(dests => 
            dests.includes(sumDest) || dests.includes(modDest)
          );
        }).forEach(param => {
          const constVar = getNodeVar(module.id, `${param}_constant`, 'constant', param);
          output += `const ${constVar} = audioCtx.createConstantSource();\n`;
          output += `${constVar}.offset.value = ${serialized[param] || 0};\n`;
          output += `${constVar}.start();\n`;
          const gainVar = getNodeVar(module.id, `${param}_gain`, 'gain', param);
          output += `const ${gainVar} = audioCtx.createGain();\n`;
          const isModulated = Array.from(connections.values()).some(dests => 
            dests.includes(`${module.id}:${param}:mod`)
          );
          output += `${gainVar}.gain.value = ${isModulated ? 0 : 1};\n`;
        });
        break;
      case 'distortion':
        const distVar = getNodeVar(module.id, 'node', 'distortion');
        output += `const ${distVar} = audioCtx.createWaveShaper();\n`;
        output += `${distVar}.curve = makeDistortionCurve({ type: '${serialized.type || 'clip'}', mix: ${serialized.mix || 50}, drive: ${serialized.drive || 10} });\n`;
        output += `${distVar}.oversample = '2x';\n`;
        // Handle parameter nodes
        (paramSliders[module.modType] || []).filter(param => {
          const sumDest = `${module.id}:${param}:sum`;
          const modDest = `${module.id}:${param}:mod`;
          return Array.from(connections.values()).some(dests => 
            dests.includes(sumDest) || dests.includes(modDest)
          );
        }).forEach(param => {
          const constVar = getNodeVar(module.id, `${param}_constant`, 'constant', param);
          output += `const ${constVar} = audioCtx.createConstantSource();\n`;
          output += `${constVar}.offset.value = ${serialized[param] || 0};\n`;
          output += `${constVar}.start();\n`;
          const gainVar = getNodeVar(module.id, `${param}_gain`, 'gain', param);
          output += `const ${gainVar} = audioCtx.createGain();\n`;
          const isModulated = Array.from(connections.values()).some(dests => 
            dests.includes(`${module.id}:${param}:mod`)
          );
          output += `${gainVar}.gain.value = ${isModulated ? 0 : 1};\n`;
        });
        break;
      case 'memo':
        output += '// No audio nodes\n';
        break;
    }
    output += '\n';
  });

  // Connect internal nodes within modules
  output += '// Internal module connections\n';
  modules.forEach(module => {
    switch (module.modType) {
      case 'oscillator':
        if (nodeVars[module.id]?.node && nodeVars[module.id]?.levelNode) {
          output += `${nodeVars[module.id].node}.connect(${nodeVars[module.id].levelNode});\n`;
        }
        break;
      case 'whitenoise':
        if (nodeVars[module.id]?.node && nodeVars[module.id]?.gainNode) {
          output += `${nodeVars[module.id].node}.connect(${nodeVars[module.id].gainNode});\n`;
        }
        break;
    }
    (paramSliders[module.modType] || []).filter(param => {
      const sumDest = `${module.id}:${param}:sum`;
      const modDest = `${module.id}:${param}:mod`;
      return Array.from(connections.values()).some(dests => 
        dests.includes(sumDest) || dests.includes(modDest)
      );
    }).forEach(param => {
      if (nodeVars[module.id]?.[`${param}_constant`] && nodeVars[module.id]?.[`${param}_gain`]) {
        output += `${nodeVars[module.id][`${param}_constant`]}.connect(${nodeVars[module.id][`${param}_gain`]});\n`;
        // Connect gain to the actual parameter
        if (module.modType === 'oscillator' && param === 'frequency') {
          output += `${nodeVars[module.id][`${param}_gain`]}.connect(${nodeVars[module.id].node}.frequency);\n`;
        } else if (module.modType === 'oscillator' && param === 'detune') {
          output += `${nodeVars[module.id][`${param}_gain`]}.connect(${nodeVars[module.id].node}.detune);\n`;
        } else if (module.modType === 'oscillator' && param === 'level') {
          output += `${nodeVars[module.id][`${param}_gain`]}.connect(${nodeVars[module.id].levelNode}.gain);\n`;
        } else if (module.modType === 'filter' && param === 'frequency') {
          output += `${nodeVars[module.id][`${param}_gain`]}.connect(${nodeVars[module.id].node}.frequency);\n`;
        } else if (module.modType === 'filter' && param === 'q') {
          output += `${nodeVars[module.id][`${param}_gain`]}.connect(${nodeVars[module.id].node}.Q);\n`;
        } else if (module.modType === 'gain' && param === 'gain') {
          output += `${nodeVars[module.id][`${param}_gain`]}.connect(${nodeVars[module.id].node}.gain);\n`;
        } else if (module.modType === 'whitenoise' && param === 'level') {
          output += `${nodeVars[module.id][`${param}_gain`]}.connect(${nodeVars[module.id].gainNode}.gain);\n`;
        } else if (module.modType === 'sequencer' && ['tempo', 'gatet', 'glide'].includes(param)) {
          // Sequencer parameters don't directly connect to audio params in this context
        } else if (module.modType === 'distortion' && ['drive', 'mix'].includes(param)) {
          // Distortion parameters are not AudioParams
        }
      }
    });
  });
  output += '\n';

  // Connect nodes between modules
  output += '// Inter-module connections\n';
  const printedConnections = new Set();
  modules.forEach(module => {
    const moduleData = pathMap.get(module.id);
    if (!moduleData) return;

    moduleData.ins.forEach(({ source, destination }) => {
      const connectionKey = `${source}:${destination}`;
      if (printedConnections.has(connectionKey)) return;
      printedConnections.add(connectionKey);

      const sourceModuleId = parseInt(source.split(':')[0]);
      const sourceModule = modules.find(mod => mod.id === sourceModuleId);
      const sourceParam = source.split(':')[1];
      const [_, destParam, mode] = destination.split(':');

      let sourceNodeVar, destNodeVar;

      // Determine source node
      if (sourceModule.modType === 'keyboard') {
        if (sourceParam === 'frequency') sourceNodeVar = nodeVars[sourceModuleId]?.detuneNode;
        if (sourceParam === 'gate') sourceNodeVar = nodeVars[sourceModuleId]?.gateNode;
      } else if (sourceModule.modType === 'sequencer') {
        if (sourceParam === 'frequency') sourceNodeVar = nodeVars[sourceModuleId]?.detuneNode;
        if (sourceParam === 'gate') sourceNodeVar = nodeVars[sourceModuleId]?.gateNode;
        if (sourceParam.startsWith('octave')) {
          const octave = sourceParam.replace('octave', '');
          sourceNodeVar = nodeVars[sourceModuleId]?.[`octaveOutput${octave}`];
        }
        if (sourceParam.startsWith('gate') && sourceParam !== 'gate') {
          const octave = sourceParam.replace('gate', '');
          sourceNodeVar = nodeVars[sourceModuleId]?.[`octaveGate${octave}`];
        }
      } else if (sourceModule.modType === 'oscillator' && sourceParam === 'audio') {
        sourceNodeVar = nodeVars[sourceModuleId]?.levelNode;
      } else if (sourceModule.modType === 'whitenoise' && sourceParam === 'audio') {
        sourceNodeVar = nodeVars[sourceModuleId]?.gainNode;
      } else if (['gain', 'filter', 'distortion', 'adsr', 'masterout', 'visualizer'].includes(sourceModule.modType) && sourceParam === 'audio') {
        sourceNodeVar = nodeVars[sourceModuleId]?.node || nodeVars[sourceModuleId]?.analyser;
      }

      // Determine destination node or parameter
      if (destParam === 'audio') {
        destNodeVar = nodeVars[module.id]?.node || nodeVars[module.id]?.analyser || nodeVars[module.id]?.inputNode;
      } else {
        if (paramSliders[module.modType]?.includes(destParam)) {
          destNodeVar = nodeVars[module.id]?.[`${destParam}_${mode === 'sum' ? 'constant' : 'gain'}`];
          destNodeVar += mode === 'sum' ? '.offset' : '.gain';
        } else if (module.modType === 'oscillator' && destParam === 'frequency') {
          destNodeVar = `${nodeVars[module.id].node}.frequency`;
        } else if (module.modType === 'oscillator' && destParam === 'detune') {
          destNodeVar = `${nodeVars[module.id].node}.detune`;
        } else if (module.modType === 'oscillator' && destParam === 'level') {
          destNodeVar = `${nodeVars[module.id].levelNode}.gain`;
        } else if (module.modType === 'filter' && destParam === 'frequency') {
          destNodeVar = `${nodeVars[module.id].node}.frequency`;
        } else if (module.modType === 'filter' && destParam === 'q') {
          destNodeVar = `${nodeVars[module.id].node}.Q`;
        } else if (module.modType === 'gain' && destParam === 'gain') {
          destNodeVar = `${nodeVars[module.id].node}.gain`;
        } else if (module.modType === 'whitenoise' && destParam === 'level') {
          destNodeVar = `${nodeVars[module.id].gainNode}.gain`;
        }
      }

      if (sourceNodeVar && destNodeVar) {
        output += `${sourceNodeVar}.connect(${destNodeVar});\n`;
      } else {
        console.warn(`Skipping connection ${source} -> ${destination}: sourceNodeVar=${sourceNodeVar}, destNodeVar=${destNodeVar}`);
      }
    });
  });

  // Copy to clipboard
  navigator.clipboard.writeText(output).then(() => {
    const originalLabel = exportSoundButton.innerHTML;
    exportSoundButton.innerHTML = 'JS Code Copied';
    exportSoundButton.classList.add('copied');
    setTimeout(() => {
      exportSoundButton.innerHTML = originalLabel;
      exportSoundButton.classList.remove('copied');
    }, 1500);    
  }).catch(err => {
    console.error('Failed to copy to clipboard:', err);
  });  
}

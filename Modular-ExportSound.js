/*
  Modular-ExportSound.js

  "Sound > JS": exports the current patch as a self-contained JS sound engine
  (copied to the clipboard) that can be dropped into a JS game.

  The exported code defines:

    async function createSound(audioCtx, options = {})

  options:
    destination     AudioNode to connect Master Out to (default audioCtx.destination)
    adsrWorkletUrl  URL of Modular-AdsrNode.js (default './Modular-AdsrNode.js')
    skipWorkletLoad true if the game already loaded Modular-AdsrNode.js
    autoStart       true to start the sequencers right away (default false, like a freshly loaded patch)

  and returns a handle:
    { masterOut, nodes, keyboards, sequencers, routers, cvs, start(), stop(), destroy() }

  Only modules wired (directly or indirectly) into Master Out are exported, and
  muted cables are left out, just like in the live patch.
*/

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

  const isMutedConnection = (sourceId, destination) =>
    mutes.includes(sourceId + ':out') || mutes.includes(destination);

  // List of live connections
  const allConnections = [];
  for (const [sourceId, destinations] of connections) {
    destinations.forEach(destination => {
      allConnections.push({ source: sourceId, destination });
    });
  }

  // Trace backwards from Master Out to find every module that feeds it
  const usedModuleIds = new Set();
  function traceModule(module) {
    if (usedModuleIds.has(module.id)) return;
    usedModuleIds.add(module.id);
    allConnections.forEach(({ source, destination }) => {
      if (parseInt(destination.split(':')[0]) !== module.id) return;
      if (isMutedConnection(source, destination)) return;
      const sourceModule = modules.find(mod => mod.id === parseInt(source.split(':')[0]));
      if (sourceModule) traceModule(sourceModule);
    });
  }
  traceModule(masterOut);

  const exportModules = modules.filter(mod => usedModuleIds.has(mod.id) && mod.modType !== 'memo');
  const exportConnections = allConnections.filter(({ source, destination }) =>
    usedModuleIds.has(parseInt(source.split(':')[0])) &&
    usedModuleIds.has(parseInt(destination.split(':')[0])) &&
    !isMutedConnection(source, destination)
  );

  const moduleById = (id) => exportModules.find(mod => mod.id === id);
  const num = (v, fallback) => (v !== undefined && v !== null && Number.isFinite(Number(v))) ? String(Number(v)) : String(fallback);
  const str = (v) => JSON.stringify(v);

  // Parameters that have slider inputs (parameterNodes: constant for sum, gain for mod)
  const paramSliders = {
    oscillator: ['frequency', 'detune', 'level'],
    sequencer: ['tempo', 'gatet', 'glide'],
    adsr: ['attack', 'decay', 'sustain', 'release'],
    whitenoise: ['level'],
    gain: ['gain'],
    filter: ['frequency', 'q'],
    distortion: ['drive', 'mix']
  };
  const paramFallbacks = {
    detune: 0, level: 1, gain: 1, q: 1, drive: 10, mix: 50, tempo: 120, gatet: 0.5, glide: 0,
    attack: 0.1, decay: 0.2, sustain: 0.7, release: 0.3
  };

  // Is a parameter's mod input patched? (the live app only checks the destination mute here)
  function isModulated(moduleId, param) {
    const modDest = moduleId + ':' + param + ':mod';
    return allConnections.some(c => c.destination === modDest && !mutes.includes(modDest));
  }

  const hasType = (type) => exportModules.some(mod => mod.modType === type);
  const workName = (typeof currentWorkName === 'string' && currentWorkName) ? currentWorkName : 'patch';

  const L = [];
  const line = (s = '') => L.push(s);
  const I = '  ';

  line('// Sound engine exported from MoD-U-LaR: ' + workName);
  line('//'); 
  line('// Usage in a game:');
  line('//   const audioCtx = new (window.AudioContext || window.webkitAudioContext)();');
  line('//   const sound = await createSound(audioCtx);' + (hasType('adsr') ? "   // needs Modular-AdsrNode.js next to this file (or options.adsrWorkletUrl)" : ''));
  line('//   sound.keyboards[0]?.noteOn(0);    // play middle C (semitone offset from C4)');
  line('//   sound.keyboards[0]?.noteOff(0);');
  line('//   sound.start(true);                // start the sequencers from step 0');
  if (hasType('cv')) {
    line('//   sound.cvs[0]?.setValue(0.5);      // move a CV module\'s value');
  }
  line('//   sound.stop();                     // stop the sequencers, release keyboard notes');
  line('//   sound.destroy();                  // stop and disconnect everything');
  line('');
  line('async function createSound(audioCtx, options = {}) {');

  if (hasType('adsr')) {
    line(I + '// ADSR envelope processor (AudioWorklet)');
    line(I + 'if (!options.skipWorkletLoad) {');
    line(I + '  try {');
    line(I + "    await audioCtx.audioWorklet.addModule(options.adsrWorkletUrl || './Modular-AdsrNode.js');");
    line(I + '  } catch (err) {');
    line(I + '    // already registered on this context is fine, anything else is a real load error');
    line(I + '    let registered = true;');
    line(I + "    try { new AudioWorkletNode(audioCtx, 'adsrProcessor'); } catch (e) { registered = false; }");
    line(I + '    if (!registered) throw err;');
    line(I + '  }');
    line(I + '}');
    line('');
  }

  line(I + 'const destination = options.destination || audioCtx.destination;');
  line(I + 'const smallAudioTime = 16 / audioCtx.sampleRate;');
  line(I + 'const nodes = {};        // moduleId -> { type, ...audio nodes }');
  line(I + 'const keyboards = [];');
  line(I + 'const sequencers = [];');
  line(I + 'const routers = [];');
  line(I + 'const cvs = [];');
  line(I + 'const sources = [];      // started source nodes, stopped on destroy()');
  line(I + 'let destroyed = false;');
  line('');

  if (hasType('whitenoise')) {
    line(I + 'function createWhiteNoiseNode(audioContext, length) {');
    line(I + '  const bufferSize = Math.round(length * audioContext.sampleRate);');
    line(I + '  const buffer = audioContext.createBuffer(1, bufferSize, audioContext.sampleRate);');
    line(I + '  const data = buffer.getChannelData(0);');
    line(I + '  for (let i = 0; i < bufferSize; i++) {');
    line(I + '    data[i] = Math.random() * 2 - 1;');
    line(I + '  }');
    line(I + '  const source = audioContext.createBufferSource();');
    line(I + '  source.buffer = buffer;');
    line(I + '  source.loop = true;');
    line(I + '  return source;');
    line(I + '}');
    line('');
  }

  if (hasType('distortion')) {
    line(I + 'function clamp(value, min, max) {');
    line(I + '  return Math.max(min, Math.min(max, value));');
    line(I + '}');
    line('');
    distortionCurveSource().forEach(s => line(s ? I + s : ''));
    line('');
  }

  if (hasType('sequencer')) {
    sequencerRuntimeSource().forEach(s => line(s ? I + s : ''));
    line('');
  }
  if (hasType('keyboard')) {
    keyboardRuntimeSource().forEach(s => line(s ? I + s : ''));
    line('');
  }
  if (hasType('router')) {
    routerRuntimeSource().forEach(s => line(s ? I + s : ''));
    line('');
  }

  // Node variable names: { moduleId: { nodeName: varName } }
  const nodeVars = {};
  function v(moduleId, nodeName) {
    return nodeVars[moduleId][nodeName];
  }
  const paramNodeVars = [];

  // Parameter nodes for a module (always present in the live app)
  function emitParameterNodes(module, serialized) {
    (paramSliders[module.modType] || []).forEach(param => {
      const c = param + '_constant_' + module.id;
      const g = param + '_gain_' + module.id;
      nodeVars[module.id][param + '_constant'] = c;
      nodeVars[module.id][param + '_gain'] = g;
      paramNodeVars.push(c, g);
      const fallback = param === 'frequency' ? (module.modType === 'filter' ? 1000 : 440) : (paramFallbacks[param] ?? 0);
      line(I + 'const ' + c + ' = audioCtx.createConstantSource();');
      line(I + c + '.offset.value = ' + num(serialized[param], fallback) + ';');
      line(I + c + '.start();');
      line(I + 'sources.push(' + c + ');');
      line(I + 'const ' + g + ' = audioCtx.createGain();');
      line(I + g + '.gain.value = ' + (isModulated(module.id, param) ? 0 : 1) + ';');
      line(I + c + '.connect(' + g + ');');
    });
  }

  // Where a parameter's gain node output goes
  function paramTarget(module, param) {
    const id = module.id;
    switch (module.modType) {
      case 'oscillator':
        if (param === 'frequency') return v(id, 'node') + '.frequency';
        if (param === 'detune') return v(id, 'node') + '.detune';
        if (param === 'level') return v(id, 'levelNode') + '.gain';
        break;
      case 'whitenoise':
        if (param === 'level') return v(id, 'gainNode') + '.gain';
        break;
      case 'gain':
        if (param === 'gain') return v(id, 'node') + '.gain';
        break;
      case 'filter':
        if (param === 'frequency') return v(id, 'node') + '.frequency';
        if (param === 'q') return v(id, 'node') + '.Q';
        break;
      case 'distortion':
        if (param === 'drive') return v(id, 'driveInputNode');
        if (param === 'mix') return v(id, 'mixInputNode');
        break;
      case 'adsr':
        if (['attack', 'decay', 'sustain', 'release'].includes(param)) return v(id, 'node') + ".parameters.get('" + param + "')";
        break;
      case 'sequencer':
        if (param === 'tempo') return v(id, 'tempoInputNode');
        if (param === 'gatet') return v(id, 'gatetInputNode');
        if (param === 'glide') return v(id, 'glideInputNode');
        break;
    }
    return null;
  }

  let masterVar = null;

  // Create nodes
  exportModules.forEach(module => {
    const serialized = module.serialize();
    const id = module.id;
    nodeVars[id] = {};
    line(I + '// Module ' + id + ': ' + module.modType);
    switch (module.modType) {
      case 'masterout': {
        const n = 'gain_' + id;
        nodeVars[id].node = n;
        masterVar = n;
        line(I + 'const ' + n + ' = audioCtx.createGain();');
        line(I + n + '.gain.value = ' + num(serialized.gain, 0.5) + ';');
        line(I + n + '.connect(destination);');
        line(I + 'nodes[' + id + "] = { type: 'masterout', node: " + n + ' };');
        break;
      }
      case 'visualizer': {
        // UI only: keep an analyser so cables into it stay valid, it goes nowhere
        const n = 'analyser_' + id;
        nodeVars[id].analyser = n;
        line(I + 'const ' + n + ' = audioCtx.createAnalyser();');
        line(I + 'nodes[' + id + "] = { type: 'visualizer', analyser: " + n + ' };');
        break;
      }
      case 'keyboard': {
        const d = 'constant_detune_' + id;
        const g = 'constant_gate_' + id;
        nodeVars[id].detuneNode = d;
        nodeVars[id].gateNode = g;
        line(I + 'const ' + d + ' = audioCtx.createConstantSource();');
        line(I + d + '.offset.value = 0;');
        line(I + d + '.start();');
        line(I + 'sources.push(' + d + ');');
        line(I + 'const ' + g + ' = audioCtx.createConstantSource();');
        line(I + g + '.offset.value = 0;');
        line(I + g + '.start();');
        line(I + 'sources.push(' + g + ');');
        line(I + 'const keyboard_' + id + ' = createKeyboard(' + id + ', ' + d + ', ' + g + ');');
        line(I + 'keyboards.push(keyboard_' + id + ');');
        line(I + 'nodes[' + id + "] = { type: 'keyboard', detuneNode: " + d + ', gateNode: ' + g + ', keyboard: keyboard_' + id + ' };');
        break;
      }
      case 'sequencer': {
        const d = 'constant_detune_' + id;
        const g = 'constant_gate_' + id;
        nodeVars[id].detuneNode = d;
        nodeVars[id].gateNode = g;
        [d, g].forEach(n => {
          line(I + 'const ' + n + ' = audioCtx.createConstantSource();');
          line(I + n + '.offset.value = 0;');
          line(I + n + '.start();');
          line(I + 'sources.push(' + n + ');');
        });
        const gi = 'analyser_gate_' + id;
        nodeVars[id].gateInputNode = gi;
        line(I + 'const ' + gi + ' = audioCtx.createAnalyser();');
        line(I + gi + '.fftSize = 32;');
        ['tempo', 'gatet', 'glide'].forEach(p => {
          const a = 'analyser_' + p + '_' + id;
          nodeVars[id][p + 'InputNode'] = a;
          line(I + 'const ' + a + ' = audioCtx.createAnalyser();');
          line(I + a + '.fftSize = 32;');
        });
        const octaveStart = serialized.octaveStart !== undefined ? parseInt(serialized.octaveStart) : 0;
        const octaveEnd = serialized.octaveEnd !== undefined ? parseInt(serialized.octaveEnd) : 1;
        const numOctaves = Math.max(0, octaveEnd - octaveStart);
        const octOuts = [];
        const octGates = [];
        for (let octave = 0; octave < numOctaves; octave++) {
          const o = 'constant_octave' + octave + '_' + id;
          const og = 'constant_gate' + octave + '_' + id;
          nodeVars[id]['octaveOutput' + octave] = o;
          nodeVars[id]['octaveGate' + octave] = og;
          [o, og].forEach(n => {
            line(I + 'const ' + n + ' = audioCtx.createConstantSource();');
            line(I + n + '.offset.value = 0;');
            line(I + n + '.start();');
            line(I + 'sources.push(' + n + ');');
          });
          octOuts.push(o);
          octGates.push(og);
        }
        emitParameterNodes(module, serialized);
        const settings = {
          tempo: serialized.tempo !== undefined ? Number(serialized.tempo) : 120,
          scale: serialized.scale || 'major',
          gatet: serialized.gatet !== undefined ? Number(serialized.gatet) : 0.5,
          glide: serialized.glide !== undefined ? Number(serialized.glide) : 0,
          measuresPerSeq: serialized.measuresPerSeq !== undefined ? parseInt(serialized.measuresPerSeq) : 4,
          beatsPerMeasure: serialized.beatsPerMeasure !== undefined ? parseInt(serialized.beatsPerMeasure) : 4,
          octaveStart, octaveEnd,
          grid: serialized.grid || null
        };
        line(I + 'const sequencer_' + id + ' = createSequencer(audioCtx, ' + id + ', ' + JSON.stringify(settings) + ', {');
        line(I + '  detuneNode: ' + d + ', gateNode: ' + g + ', gateInputNode: ' + gi + ',');
        line(I + '  tempoInputNode: ' + v(id, 'tempoInputNode') + ', gatetInputNode: ' + v(id, 'gatetInputNode') + ', glideInputNode: ' + v(id, 'glideInputNode') + ',');
        line(I + '  octaveOutputNodes: [' + octOuts.join(', ') + '], octaveGateNodes: [' + octGates.join(', ') + '],');
        line(I + '  smallAudioTime, isDestroyed: () => destroyed');
        line(I + '});');
        line(I + 'sequencers.push(sequencer_' + id + ');');
        line(I + 'nodes[' + id + "] = { type: 'sequencer', detuneNode: " + d + ', gateNode: ' + g + ', sequencer: sequencer_' + id + ' };');
        break;
      }
      case 'adsr': {
        const n = 'adsr_' + id;
        nodeVars[id].node = n;
        line(I + 'const ' + n + " = new AudioWorkletNode(audioCtx, 'adsrProcessor', {");
        line(I + '  numberOfInputs: 1,');
        line(I + '  numberOfOutputs: 1,');
        line(I + '  outputChannelCount: [1]');
        line(I + '});');
        line(I + '// base values come from the parameter constant sources (sum/mod inputs)');
        ['attack', 'decay', 'sustain', 'release'].forEach(p => {
          line(I + n + ".parameters.get('" + p + "').value = 0;");
        });
        emitParameterNodes(module, serialized);
        line(I + 'nodes[' + id + "] = { type: 'adsr', node: " + n + ' };');
        break;
      }
      case 'router': {
        const numInputs = serialized.numInputs !== undefined ? Math.max(1, Math.min(16, parseInt(serialized.numInputs) || 1)) : 2;
        const numOutputs = serialized.numOutputs !== undefined ? Math.max(1, Math.min(16, parseInt(serialized.numOutputs) || 1)) : 2;
        const inputStates = Array.from({ length: numInputs }, (_, i) => !!(serialized.inputStates && serialized.inputStates[i]));
        const outputStates = Array.from({ length: numOutputs }, (_, i) => !!(serialized.outputStates && serialized.outputStates[i]));
        const settings = {
          numInputs, numOutputs,
          inputMode: serialized.inputMode || 'AND',
          outputMode: serialized.outputMode || 'AND',
          inputStates, outputStates
        };
        const isel = 'analyser_inputSelect_' + id;
        const osel = 'analyser_outputSelect_' + id;
        const sum = 'gain_sum_' + id;
        nodeVars[id].inputSelectNode = isel;
        nodeVars[id].outputSelectNode = osel;
        nodeVars[id].sumNode = sum;
        line(I + 'const ' + isel + ' = audioCtx.createAnalyser();');
        line(I + isel + '.fftSize = 32;');
        line(I + 'const ' + osel + ' = audioCtx.createAnalyser();');
        line(I + osel + '.fftSize = 32;');
        line(I + 'const ' + sum + ' = audioCtx.createGain();');
        const ins = [];
        const outs = [];
        for (let i = 0; i < numInputs; i++) {
          const n = 'gain_input' + i + '_' + id;
          nodeVars[id]['input_' + i] = n;
          line(I + 'const ' + n + ' = audioCtx.createGain();');
          ins.push(n);
        }
        for (let i = 0; i < numOutputs; i++) {
          const n = 'gain_output' + i + '_' + id;
          nodeVars[id]['output_' + i] = n;
          line(I + 'const ' + n + ' = audioCtx.createGain();');
          outs.push(n);
        }
        // a select CV only acts while a cable is patched (and not muted)
        const selConnected = (name) => exportConnections.some(c => c.destination === id + ':' + name + ':sum');
        line(I + 'const router_' + id + ' = createRouter(audioCtx, ' + id + ', ' + JSON.stringify(settings) + ', {');
        line(I + '  inputSelectNode: ' + isel + ', outputSelectNode: ' + osel + ', sumNode: ' + sum + ',');
        line(I + '  inputNodes: [' + ins.join(', ') + '], outputNodes: [' + outs.join(', ') + '],');
        line(I + '  inputSelectConnected: ' + selConnected('inputSelect_audio') + ', outputSelectConnected: ' + selConnected('outputSelect_audio') + ',');
        line(I + '  isDestroyed: () => destroyed');
        line(I + '});');
        line(I + 'routers.push(router_' + id + ');');
        line(I + 'nodes[' + id + "] = { type: 'router', sumNode: " + sum + ', inputNodes: [' + ins.join(', ') + '], outputNodes: [' + outs.join(', ') + '], router: router_' + id + ' };');
        break;
      }
      case 'oscillator': {
        const n = 'osc_' + id;
        const l = 'gain_level_' + id;
        nodeVars[id].node = n;
        nodeVars[id].levelNode = l;
        line(I + 'const ' + n + ' = audioCtx.createOscillator();');
        line(I + n + '.type = ' + str(serialized.type || 'sine') + ';');
        line(I + n + '.frequency.value = 0;');
        line(I + n + '.detune.value = 0;');
        line(I + n + '.start();');
        line(I + 'sources.push(' + n + ');');
        line(I + 'const ' + l + ' = audioCtx.createGain();');
        line(I + l + '.gain.value = 0;');
        line(I + n + '.connect(' + l + ');');
        emitParameterNodes(module, serialized);
        line(I + 'nodes[' + id + "] = { type: 'oscillator', node: " + n + ', levelNode: ' + l + ' };');
        break;
      }
      case 'whitenoise': {
        const n = 'noise_' + id;
        const l = 'gain_level_' + id;
        nodeVars[id].node = n;
        nodeVars[id].gainNode = l;
        line(I + 'const ' + n + ' = createWhiteNoiseNode(audioCtx, 4);');
        line(I + n + '.start();');
        line(I + 'sources.push(' + n + ');');
        line(I + 'const ' + l + ' = audioCtx.createGain();');
        line(I + l + '.gain.value = 0;');
        line(I + n + '.connect(' + l + ');');
        emitParameterNodes(module, serialized);
        line(I + 'nodes[' + id + "] = { type: 'whitenoise', node: " + n + ', gainNode: ' + l + ' };');
        break;
      }
      case 'cv': {
        const n = 'constant_cv_' + id;
        nodeVars[id].node = n;
        // scale + bipolar; older patches saved a 'range' like '0..1' or '-1200..1200'
        const cvLegacy = { '0..1': [1, false], '-1..1': [1, true], '0..10': [10, false], '-100..100': [100, true], '-1200..1200': [1200, true], '0..2000': [2400, false] };
        const legacy = serialized.scale === undefined && Object.prototype.hasOwnProperty.call(cvLegacy, serialized.range) ? cvLegacy[serialized.range] : null;
        let cvScale = serialized.scale !== undefined ? Number(serialized.scale) : (legacy ? legacy[0] : 1);
        if (cvScale === 2000) cvScale = 2400;  // old 2000 scale is now 2400
        if (![1, 10, 100, 1200, 2400].includes(cvScale)) cvScale = 1;
        const cvBipolar = serialized.bipolar !== undefined ? (serialized.bipolar === true || serialized.bipolar === 'true') : (legacy ? legacy[1] : false);
        line(I + 'const ' + n + ' = audioCtx.createConstantSource();');
        line(I + n + '.offset.value = ' + num(serialized.value, 0) + ';');
        line(I + n + '.start();');
        line(I + 'sources.push(' + n + ');');
        line(I + 'cvs.push({');
        line(I + '  id: ' + id + ',');
        line(I + '  scale: ' + cvScale + ',');
        line(I + '  bipolar: ' + cvBipolar + ',');
        line(I + '  node: ' + n + ',');
        line(I + '  getValue() { return ' + n + '.offset.value; },');
        line(I + '  setValue(value) {');
        line(I + '    value = Number(value);');
        line(I + '    if (!Number.isFinite(value)) return;');
        line(I + '    const min = ' + (cvBipolar ? -cvScale : 0) + ', max = ' + cvScale + ';');
        line(I + '    ' + n + '.offset.setTargetAtTime(Math.max(min, Math.min(max, value)), audioCtx.currentTime, smallAudioTime);');
        line(I + '  }');
        line(I + '});');
        line(I + 'nodes[' + id + "] = { type: 'cv', node: " + n + ', cv: cvs[cvs.length - 1] };');
        break;
      }
      case 'gain': {
        const n = 'gain_' + id;
        nodeVars[id].node = n;
        line(I + 'const ' + n + ' = audioCtx.createGain();');
        line(I + n + '.gain.value = 0;');
        emitParameterNodes(module, serialized);
        // +1 IN: hidden constant 1 into the Gain input, only while on and no unmuted audio cable is patched in
        const dcPatched = exportConnections.some(c => c.destination === id + ':audio:sum');
        if (serialized.dcInput === true && !dcPatched) {
          const dc = 'gain_dc_' + id;
          line(I + 'const ' + dc + ' = audioCtx.createConstantSource();  // +1 IN');
          line(I + dc + '.offset.value = 1;');
          line(I + dc + '.connect(' + n + ');');
          line(I + dc + '.start();');
          line(I + 'sources.push(' + dc + ');');
        }
        line(I + 'nodes[' + id + "] = { type: 'gain', node: " + n + ' };');
        break;
      }
      case 'filter': {
        const n = 'filter_' + id;
        nodeVars[id].node = n;
        line(I + 'const ' + n + ' = audioCtx.createBiquadFilter();');
        line(I + n + '.type = ' + str(serialized.type || 'lowpass') + ';');
        line(I + n + '.frequency.value = ' + num(serialized.frequency, 1000) + ';  // same as the live Filter module');
        line(I + n + '.Q.value = 0;');
        emitParameterNodes(module, serialized);
        line(I + 'nodes[' + id + "] = { type: 'filter', node: " + n + ' };');
        break;
      }
      case 'distortion': {
        const n = 'distortion_' + id;
        const di = 'analyser_drive_' + id;
        const mi = 'analyser_mix_' + id;
        nodeVars[id].node = n;
        nodeVars[id].driveInputNode = di;
        nodeVars[id].mixInputNode = mi;
        const type = str(serialized.type || 'clip');
        const mix = num(serialized.mix, 50);
        const drive = num(serialized.drive, 10);
        line(I + 'const ' + n + ' = audioCtx.createWaveShaper();');
        line(I + n + '.curve = makeDistortionCurve({ type: ' + type + ', mix: ' + mix + ', drive: ' + drive + ' });');
        line(I + n + ".oversample = '2x';");
        line(I + 'const ' + di + ' = audioCtx.createAnalyser();');
        line(I + di + '.fftSize = 32;');
        line(I + 'const ' + mi + ' = audioCtx.createAnalyser();');
        line(I + mi + '.fftSize = 32;');
        emitParameterNodes(module, serialized);
        line(I + '// drive/mix are not AudioParams: poll their parameter outputs and rebuild the curve');
        line(I + '{');
        line(I + '  const paramData = new Float32Array(32);');
        line(I + '  let effectiveDrive = ' + drive + ';');
        line(I + '  let effectiveMix = ' + mix + ';');
        line(I + '  const readParam = (analyser, fallback) => {');
        line(I + '    analyser.getFloatTimeDomainData(paramData);');
        line(I + '    const value = paramData[31];');
        line(I + '    return Number.isFinite(value) ? value : fallback;');
        line(I + '  };');
        line(I + '  const loop = () => {');
        line(I + '    if (destroyed) return;');
        line(I + '    requestAnimationFrame(loop);');
        line(I + "    if (audioCtx.state !== 'running') return;");
        line(I + '    const drive = Math.max(0, readParam(' + di + ', ' + drive + '));');
        line(I + '    const mix = clamp(readParam(' + mi + ', ' + mix + '), 0, 100);');
        line(I + '    if (Math.abs(drive - effectiveDrive) > 0.001 || Math.abs(mix - effectiveMix) > 0.001) {');
        line(I + '      effectiveDrive = drive;');
        line(I + '      effectiveMix = mix;');
        line(I + '      ' + n + '.curve = makeDistortionCurve({ type: ' + type + ', mix: effectiveMix, drive: effectiveDrive });');
        line(I + '      ' + n + ".oversample = '2x';");
        line(I + '    }');
        line(I + '  };');
        line(I + '  requestAnimationFrame(loop);');
        line(I + '}');
        line(I + 'nodes[' + id + "] = { type: 'distortion', node: " + n + ', driveInputNode: ' + di + ', mixInputNode: ' + mi + ' };');
        break;
      }
    }
    line('');
  });

  // Connect parameter gain nodes to their targets
  line(I + '// Parameter nodes -> module parameters');
  exportModules.forEach(module => {
    (paramSliders[module.modType] || []).forEach(param => {
      const target = paramTarget(module, param);
      if (target && nodeVars[module.id][param + '_gain']) {
        line(I + v(module.id, param + '_gain') + '.connect(' + target + ');');
      }
    });
  });
  line('');

  // Source node for an output port
  function sourceNodeVar(sourceModule, sourceParam) {
    const id = sourceModule.id;
    switch (sourceModule.modType) {
      case 'keyboard':
      case 'sequencer': {
        if (sourceParam === 'frequency') return nodeVars[id].detuneNode;
        if (sourceParam === 'gate') return nodeVars[id].gateNode;
        if (sourceModule.modType === 'sequencer') {
          let m = /^octave(\d+)$/.exec(sourceParam);
          if (m) return nodeVars[id]['octaveOutput' + m[1]];
          m = /^gate(\d+)$/.exec(sourceParam);
          if (m) return nodeVars[id]['octaveGate' + m[1]];
        }
        return null;
      }
      case 'oscillator':
        return sourceParam === 'audio' ? nodeVars[id].levelNode : null;
      case 'cv':
        return sourceParam === 'audio' ? nodeVars[id].node : null;
      case 'whitenoise':
        return sourceParam === 'audio' ? nodeVars[id].gainNode : null;
      case 'adsr':
        return sourceParam === 'level' ? nodeVars[id].node : null;
      case 'router': {
        const m = /^output_(\d+)_audio$/.exec(sourceParam);
        return m ? nodeVars[id]['output_' + m[1]] : null;
      }
      case 'gain':
      case 'filter':
      case 'distortion':
        return sourceParam === 'audio' ? nodeVars[id].node : null;
    }
    return null;
  }

  // Destination for an input port
  function destTarget(destModule, destParam, mode) {
    const id = destModule.id;
    if (paramSliders[destModule.modType]?.includes(destParam)) {
      if (mode === 'mod') return nodeVars[id][destParam + '_gain'] ? nodeVars[id][destParam + '_gain'] + '.gain' : null;
      return nodeVars[id][destParam + '_constant'] ? nodeVars[id][destParam + '_constant'] + '.offset' : null;
    }
    if (destParam === 'audio') {
      switch (destModule.modType) {
        case 'masterout':
        case 'gain':
        case 'filter':
        case 'distortion':
        case 'adsr':
          return nodeVars[id].node;
        case 'visualizer':
          return nodeVars[id].analyser;
        case 'sequencer':
          return nodeVars[id].gateInputNode;
      }
    }
    if (destModule.modType === 'router') {
      if (destParam === 'inputSelect_audio') return nodeVars[id].inputSelectNode;
      if (destParam === 'outputSelect_audio') return nodeVars[id].outputSelectNode;
      const m = /^input_(\d+)_audio$/.exec(destParam);
      if (m) return nodeVars[id]['input_' + m[1]];
    }
    return null;
  }

  line(I + '// Connections between modules');
  exportConnections.forEach(({ source, destination }) => {
    const sourceModule = moduleById(parseInt(source.split(':')[0]));
    const destModule = moduleById(parseInt(destination.split(':')[0]));
    if (!sourceModule || !destModule) return;
    const sourceParam = source.split(':')[1];
    const [, destParam, mode = 'sum'] = destination.split(':');
    const s = sourceNodeVar(sourceModule, sourceParam);
    const d = destTarget(destModule, destParam, mode);
    if (s && d) {
      line(I + s + '.connect(' + d + ');  // ' + source + ' -> ' + destination);
    } else {
      line(I + '// skipped ' + source + ' -> ' + destination);
      console.warn('ExportSound: skipping connection ' + source + ' -> ' + destination);
    }
  });
  line('');

  line(I + 'const paramNodes = [' + paramNodeVars.join(', ') + '];');
  line('');
  line(I + '// Control handle for the game');
  line(I + 'const handle = {');
  line(I + '  masterOut: ' + (masterVar || 'null') + ',');
  line(I + '  nodes,');
  line(I + '  keyboards,');
  line(I + '  sequencers,');
  line(I + '  routers,');
  line(I + '  cvs,');
  line(I + '  // start all sequencers (reset = true starts from step 0)');
  line(I + '  start(reset = false) {');
  line(I + "    if (audioCtx.state === 'suspended') audioCtx.resume();");
  line(I + '    sequencers.forEach(seq => seq.start(reset));');
  line(I + '  },');
  line(I + '  // stop all sequencers and release all keyboard notes');
  line(I + '  stop() {');
  line(I + '    sequencers.forEach(seq => seq.stop());');
  line(I + '    keyboards.forEach(kb => kb.allNotesOff());');
  line(I + '  },');
  line(I + '  // stop and disconnect everything this sound created');
  line(I + '  destroy() {');
  line(I + '    if (destroyed) return;');
  line(I + '    handle.stop();');
  line(I + '    destroyed = true;');
  line(I + '    sequencers.forEach(seq => seq.destroy());');
  line(I + '    routers.forEach(r => r.destroy());');
  line(I + '    sources.forEach(src => { try { src.stop(); } catch (e) {} });');
  line(I + '    Object.values(nodes).forEach(m => Object.values(m).forEach(n => {');
  line(I + "      if (n && typeof n.disconnect === 'function') { try { n.disconnect(); } catch (e) {} }");
  line(I + '      else if (Array.isArray(n)) n.forEach(x => { try { x.disconnect(); } catch (e) {} });');
  line(I + '    }));');
  line(I + '    paramNodes.forEach(n => { try { n.disconnect(); } catch (e) {} });');
  line(I + '  }');
  line(I + '};');
  line('');
  line(I + '// sequencers stay stopped unless the game asks for them to start right away');
  line(I + 'if (options.autoStart === true) {');
  line(I + '  sequencers.forEach(seq => seq.start(true));');
  line(I + '}');
  line('');
  line(I + 'return handle;');
  line('}');
  line('');

  const output = L.join('\n');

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

  return output;
}

// Exact copy of DistortionModule.makeDistortionCurve (odd 257 samples, center forced to 0)
function distortionCurveSource() {
  return [
    'function makeDistortionCurve({ type = \'clip\', mix = 50, drive = 10, samples = 257 }) {',
    '  // odd sample count ensures input 0 maps to an exact center sample (no DC offset on silence)',
    '  if (samples % 2 === 0) {  samples += 1;  }',
    '  const curve = new Float32Array(samples);',
    '  const normalizedMix = mix / 100;',
    '',
    '  for (let i = 0; i < samples; i++) {',
    '    const x = (i * 2) / (samples - 1) - 1;',
    '    let y;',
    '',
    '    let yTransform;',
    '    switch (type) {',
    '      case \'clip\':',
    '        yTransform = Math.tanh(x * (1 + normalizedMix * 20 * drive));',
    '        break;',
    '      case \'fuzz\':',
    '        if (normalizedMix === 0) {',
    '          yTransform = 0;',
    '        } else {',
    '          const effectiveDrive = drive + 0.1;',
    '          const scale = 1 - Math.exp(-normalizedMix * effectiveDrive);',
    '          yTransform = Math.sign(x) * (1 - Math.exp(-Math.abs(x) * (normalizedMix * effectiveDrive))) / scale;',
    '        }',
    '        break;',
    '      case \'fold\':',
    '        yTransform = Math.sin(x * (1 + normalizedMix * drive));',
    '        break;',
    '      case \'overdrive\':',
    '        const driveFactor = 1 + normalizedMix * drive * 3;',
    '        const bias = 0.3 * normalizedMix;',
    '        const input = x + bias * Math.sign(x) * x * x;',
    '        yTransform = (input - 0.1 * input * input * input) * driveFactor;',
    '        yTransform = clamp(yTransform, -1, 1);',
    '        break;',
    '      case \'bitcrusher\':',
    '        // Scale bit depth from 8 (clean) to 1 (extreme 2-bit) based on drive',
    '        const bitDepth = Math.max(1, Math.floor(8 - normalizedMix * drive * 0.8));',
    '        const step = 2 / (Math.pow(2, bitDepth) - 1);',
    '        // Simulate sample rate reduction by holding samples',
    '        const sampleHold = Math.floor(1 + normalizedMix * drive * 5); // Increase hold for more aliasing',
    '        const shouldHold = i % sampleHold !== 0;',
    '        if (shouldHold && i > 0) {',
    '          yTransform = curve[i - 1]; // Hold previous sample',
    '        } else {',
    '          // Quantize to lower bit depth',
    '          let quantized = Math.round(x / step) * step;',
    '          // Add distortion by amplifying and clipping',
    '          const distortionFactor = 1 + normalizedMix * drive * 2;',
    '          yTransform = Math.tanh(quantized * distortionFactor);',
    '        }',
    '        break;',
    '      case \'overdrive2\':',
    '        yTransform = Math.tanh(drive * x) * (1 + 0.5 * Math.abs(x)) - 0.3 * Math.sin(Math.PI * x);',
    '        break;',
    '      default:',
    '        yTransform = x;',
    '    }',
    '    y = (1 - normalizedMix) * x + normalizedMix * clamp(yTransform, -1, 1);',
    '    curve[i] = y;',
    '  }',
    '  curve[(samples - 1) / 2] = 0;',
    '  return curve;',
    '}'
  ];
}

// Runtime for exported sequencers, mirrors SequencerModule playback
function sequencerRuntimeSource() {
  return String.raw`const seqScales = [
  { value: 'major', notes: [0, 2, 4, 5, 7, 9, 11, 12] },
  { value: 'minor', notes: [0, 2, 3, 5, 7, 8, 10, 12] },
  { value: 'major7th', notes: [0, 4, 7, 11, 12, 16, 19, 23] },
  { value: 'minor7th', notes: [0, 3, 7, 10, 12, 15, 19, 22] },
  { value: 'majorPentatonic', notes: [0, 4, 7, 12] },
  { value: 'minorPentatonic', notes: [0, 3, 7, 12] },
  { value: 'gate01', notes: [0, .01] },
  { value: 'level3', notes: [0, .005, .01] },
  { value: 'level5', notes: [0, .0025, .005, .0075, .01] },
  { value: 'level8', notes: [0, .001, .002, .003, .004, .005, .006, .007, .008, .009, .01] }
];

function createSequencer(audioCtx, id, settings, n) {
  const seq = {
    id,
    tempo: settings.tempo,
    gatet: settings.gatet,
    glide: settings.glide,
    beatsPerMeasure: settings.beatsPerMeasure,
    octaveStart: settings.octaveStart,
    octaveEnd: settings.octaveEnd,
    currentStep: 0,
    nextStepTime: 0,
    isRunning: false,
    activeNote: null,
    lastInputGate: 0,
    inputData: new Float32Array(32),
    paramData: new Float32Array(32),
    effectiveTempo: settings.tempo,
    effectiveGatet: settings.gatet,
    effectiveGlide: settings.glide,
    frame: null
  };

  const scaleObj = seqScales.find(scale => scale.value === settings.scale);
  const intervals = scaleObj ? scaleObj.notes : seqScales[0].notes;
  const notesOctLen = intervals.length - 1;
  const octaveNote = intervals[notesOctLen];
  seq.sequenceLength = settings.measuresPerSeq * settings.beatsPerMeasure;
  seq.sequenceHeight = (seq.octaveEnd - seq.octaveStart) * notesOctLen + 1;
  seq.grid = settings.grid || Array(seq.sequenceHeight).fill().map(() => Array(seq.sequenceLength).fill(0));

  let notes = [];
  for (let octave = seq.octaveStart; octave < seq.octaveEnd; octave++) {
    const currentIntervals = (octave === seq.octaveEnd - 1) ? intervals : intervals.slice(0, notesOctLen);
    currentIntervals.forEach(interval => {
      notes.push((octave * octaveNote + interval) * 100);
    });
  }
  notes = notes.reverse();

  // same as setPlayPause(state, reset)
  function setPlayPause(state = 'toggle', reset = false) {
    seq.isRunning = state == 'toggle' ? !seq.isRunning : state;
    seq.isRunning = seq.isRunning && !!audioCtx && audioCtx.state == 'running';
    if (reset) {
      seq.currentStep = 0;
    }
    if (seq.isRunning) {  // if starting, back a step to start from current step
      seq.currentStep = (seq.currentStep - 1) % seq.sequenceLength;
      seq.nextStepTime = audioCtx.currentTime;
    } else {
      stopSequence();
    }
  }

  function stopSequence() {
    if (!audioCtx) return;
    n.gateNode.offset.cancelScheduledValues(audioCtx.currentTime);
    n.gateNode.offset.linearRampToValueAtTime(0, audioCtx.currentTime + n.smallAudioTime);
    n.octaveGateNodes.forEach(node => {
      node.offset.cancelScheduledValues(audioCtx.currentTime);
      node.offset.linearRampToValueAtTime(0, audioCtx.currentTime + n.smallAudioTime);
    });
  }

  function readParamInput(analyserNode, fallback) {
    if (!analyserNode) {  return fallback;  }
    analyserNode.getFloatTimeDomainData(seq.paramData);
    const value = seq.paramData[31];
    return Number.isFinite(value) ? value : fallback;
  }

  // effective tempo/gatet/glide = (slider value + sum inputs) * mod inputs
  function updateEffectiveParams() {
    const tempo = Math.max(1, readParamInput(n.tempoInputNode, seq.tempo));
    seq.effectiveGatet = Math.max(0, readParamInput(n.gatetInputNode, seq.gatet));
    seq.effectiveGlide = Math.max(0, readParamInput(n.glideInputNode, seq.glide));
    if (tempo !== seq.effectiveTempo) {
      updatePerTempo(seq.effectiveTempo, tempo);
      seq.effectiveTempo = tempo;
    }
  }

  function updatePerTempo(oldTempo, newTempo) {
    if (!seq.isRunning || !audioCtx || !oldTempo) {  return;  }
    const currentTime = audioCtx.currentTime;
    const oldStepDuration = 60000 / oldTempo / seq.beatsPerMeasure / 1000;
    const timeInStep = currentTime - (seq.nextStepTime - oldStepDuration);
    const fractionalStep = timeInStep / oldStepDuration;
    const newStepDuration = 60000 / newTempo / seq.beatsPerMeasure / 1000;
    seq.nextStepTime = currentTime + (1 - fractionalStep) * newStepDuration;
  }

  function updateOutputs() {
    let activeNote = null;
    let gateOn = seq.isRunning;
    let isTieNote = false;
    const octaveActiveNotes = new Map();
    const octaveGates = new Map();

    if (seq.isRunning) {
      for (let row = 0; row < seq.sequenceHeight; row++) {
        if (!seq.grid[row]) continue;
        if (seq.grid[row][seq.currentStep] === 1 || seq.grid[row][seq.currentStep] === 2) {
          gateOn = true;
          if (activeNote === null || row < activeNote.row) {
            activeNote = { row, cents: notes[row] };
            isTieNote = seq.grid[row][seq.currentStep] === 2;
          }
          const octaveIndex = Math.min(
            Math.floor((seq.sequenceHeight - 1 - row) / notesOctLen),
            seq.octaveEnd - seq.octaveStart - 1
          );
          if (!octaveActiveNotes.has(octaveIndex) || row < octaveActiveNotes.get(octaveIndex).row) {
            octaveActiveNotes.set(octaveIndex, { row, cents: notes[row] });
            octaveGates.set(octaveIndex, true);
          }
        }
      }
    }

    const currentTime = audioCtx.currentTime;
    const stepDuration = 60000 / seq.effectiveTempo / seq.beatsPerMeasure / 1000;
    const gatePercentage = seq.effectiveGatet;
    const gateDuration = gatePercentage * stepDuration;
    const currentStepStartTime = seq.nextStepTime - stepDuration;
    const timeSinceStep = currentTime - currentStepStartTime;

    let isSustainedByTie = false;
    if (activeNote) {
      let nextStep = (seq.currentStep + 1) % seq.sequenceLength;
      if (seq.grid.some(row => row[nextStep] === 2)) {
        isSustainedByTie = true;
      }
    }

    const isGateActive = gateOn && activeNote && (
      isSustainedByTie ||
      gatePercentage >= 1 ||
      timeSinceStep <= gateDuration
    );

    if (activeNote) {
      const targetCents = activeNote.cents;
      if (isTieNote && seq.effectiveGlide > 0 && seq.activeNote !== null) {
        const glideDuration = gateDuration * seq.effectiveGlide;
        const startCents = seq.activeNote;
        const centsDiff = targetCents - startCents;
        const glideStartTime = currentStepStartTime;
        const elapsed = currentTime - glideStartTime;
        let t = Math.min(elapsed / glideDuration, 1);
        t = 1 - (1 - t) ** 1.5;
        const currentCents = startCents + t * centsDiff;
        n.detuneNode.offset.setValueAtTime(currentCents, currentTime);
        seq.activeNote = currentCents;
      } else {
        n.detuneNode.offset.setValueAtTime(targetCents, currentTime);
        seq.activeNote = targetCents;
      }
    } else {
      seq.activeNote = null;
    }

    n.gateNode.offset.setTargetAtTime(isGateActive ? 1 : 0, currentTime, n.smallAudioTime);

    n.octaveOutputNodes.forEach((detuneNode, octaveIndex) => {
      const activeOctaveNote = octaveActiveNotes.get(octaveIndex);
      if (activeOctaveNote && isGateActive) {
        detuneNode.offset.setValueAtTime(activeOctaveNote.cents, currentTime);
      }
    });
    n.octaveGateNodes.forEach((gateNode, octaveIndex) => {
      const gateActive = octaveGates.get(octaveIndex) && isGateActive;
      gateNode.offset.setTargetAtTime(gateActive ? 1 : 0, currentTime, n.smallAudioTime);
    });
  }

  function updateSequence() {
    if (n.isDestroyed()) return;
    seq.frame = requestAnimationFrame(updateSequence);
    if (!audioCtx) return;
    if (audioCtx.state !== 'running' && seq.isRunning) {
      setPlayPause(false);
      return;
    }

    // listen for gate input toggles (always)
    n.gateInputNode.getFloatTimeDomainData(seq.inputData);
    const inputGate = seq.inputData[31] || 0;
    if (seq.lastInputGate < .95 && inputGate >= 0.95 && !seq.isRunning) {
      setPlayPause(true, 'reset');
    } else
    if (seq.lastInputGate > .05 && inputGate <= 0.05 && seq.isRunning) {
      setPlayPause(false);
    }
    seq.lastInputGate = inputGate;

    updateEffectiveParams();

    if (!seq.isRunning) { return; }

    const currentTime = audioCtx.currentTime;
    const stepDuration = 60000 / seq.effectiveTempo / seq.beatsPerMeasure / 1000;
    if (currentTime >= seq.nextStepTime) {
      seq.currentStep = (seq.currentStep + 1) % seq.sequenceLength;
      seq.nextStepTime += stepDuration;
    }
    updateOutputs();
  }
  seq.frame = requestAnimationFrame(updateSequence);

  seq.start = (reset = true) => {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    if (!seq.isRunning) setPlayPause(true, reset ? 'reset' : false);
    else if (reset) { setPlayPause(false); setPlayPause(true, 'reset'); }
  };
  seq.stop = () => { if (seq.isRunning) setPlayPause(false); };
  seq.toggle = () => setPlayPause('toggle');
  seq.reset = () => { seq.currentStep = 0; };
  seq.destroy = () => { if (seq.frame) cancelAnimationFrame(seq.frame); };
  return seq;
}`.split('\n');
}

// Runtime for exported keyboards, mirrors KeyboardModule note handling (last pressed note wins)
function keyboardRuntimeSource() {
  return String.raw`function createKeyboard(id, detuneNode, gateNode) {
  const kb = { id, pressedKeys: [], activeNote: null, pitchBendCents: 0 };

  function updateOutputs() {
    if (kb.activeNote) {
      // pitch plus pitch bend (+/- 2 semitones)
      const cents = kb.activeNote.offsetNote * 100 + (kb.pitchBendCents || 0);
      detuneNode.offset.setValueAtTime(cents, audioCtx.currentTime);
      gateNode.offset.setValueAtTime(1, audioCtx.currentTime);
    } else {
      gateNode.offset.setValueAtTime(0, audioCtx.currentTime);
    }
  }

  function updateActiveNote() {
    if (kb.pressedKeys.length === 0) {
      kb.activeNote = null;
    } else {
      const latestEntry = kb.pressedKeys[kb.pressedKeys.length - 1];
      kb.activeNote = { offsetNote: latestEntry.offsetNote, velocity: latestEntry.velocity };
    }
    updateOutputs();
  }

  // semitoneOffset is relative to C4 (0 = C4, 12 = C5, -12 = C3)
  kb.noteOn = (semitoneOffset, velocity = 127) => {
    if (kb.pressedKeys.findIndex(entry => entry.offsetNote === semitoneOffset) === -1) {
      kb.pressedKeys.push({ offsetNote: semitoneOffset, velocity });
    }
    updateActiveNote();
  };
  kb.noteOff = (semitoneOffset) => {
    kb.pressedKeys = kb.pressedKeys.filter(entry => entry.offsetNote !== semitoneOffset);
    updateActiveNote();
  };
  kb.allNotesOff = () => {
    kb.pressedKeys = [];
    updateActiveNote();
  };
  kb.pitchBend = (cents) => {
    kb.pitchBendCents = cents;
    updateOutputs();
  };
  kb.detuneNode = detuneNode;
  kb.gateNode = gateNode;
  return kb;
}`.split('\n');
}

// Runtime for exported routers, mirrors RouterModule routing and CV select
function routerRuntimeSource() {
  return String.raw`function createRouter(audioCtx, id, settings, n) {
  const r = {
    id,
    numInputs: settings.numInputs,
    numOutputs: settings.numOutputs,
    inputMode: settings.inputMode,
    outputMode: settings.outputMode,
    inputStates: settings.inputStates.slice(),
    outputStates: settings.outputStates.slice(),
    inputSelectData: new Float32Array(32),
    outputSelectData: new Float32Array(32),
    lastInputSelect: 0,
    lastOutputSelect: 0,
    frame: null
  };

  function updateRouting() {
    n.inputNodes.forEach(node => node.disconnect());
    n.sumNode.disconnect();
    r.inputStates.forEach((state, i) => {
      if (state) n.inputNodes[i].connect(n.sumNode);
    });
    r.outputStates.forEach((state, i) => {
      if (state) n.sumNode.connect(n.outputNodes[i]);
    });
  }

  // OR: only one at a time, AND: any combination
  r.toggleInput = (index) => {
    if (index < 0 || index >= r.numInputs) return;
    if (r.inputMode === 'OR' && !r.inputStates[index]) r.inputStates.fill(false);
    r.inputStates[index] = !r.inputStates[index];
    updateRouting();
  };
  r.toggleOutput = (index) => {
    if (index < 0 || index >= r.numOutputs) return;
    if (r.outputMode === 'OR' && !r.outputStates[index]) r.outputStates.fill(false);
    r.outputStates[index] = !r.outputStates[index];
    updateRouting();
  };
  r.setInput = (index, on) => { if (!!r.inputStates[index] !== !!on) r.toggleInput(index); };
  r.setOutput = (index, on) => { if (!!r.outputStates[index] !== !!on) r.toggleOutput(index); };

  function updateAnalysers() {
    if (n.isDestroyed()) return;
    r.frame = requestAnimationFrame(updateAnalysers);
    if (!audioCtx || audioCtx.state !== 'running') return;

    // CV select: a CV of N selects input/output N (like pressing its toggle)
    n.inputSelectNode.getFloatTimeDomainData(r.inputSelectData);
    let inputValue = n.inputSelectConnected ? Math.round(r.inputSelectData[31]) : 0;
    if (inputValue !== r.lastInputSelect) {
      r.lastInputSelect = inputValue;
      if (inputValue >= 1 && inputValue <= r.numInputs) r.toggleInput(inputValue - 1);
    }
    n.outputSelectNode.getFloatTimeDomainData(r.outputSelectData);
    let outputValue = n.outputSelectConnected ? Math.round(r.outputSelectData[31]) : 0;
    if (outputValue !== r.lastOutputSelect) {
      r.lastOutputSelect = outputValue;
      if (outputValue >= 1 && outputValue <= r.numOutputs) r.toggleOutput(outputValue - 1);
    }
  }

  updateRouting();
  r.frame = requestAnimationFrame(updateAnalysers);
  r.destroy = () => { if (r.frame) cancelAnimationFrame(r.frame); };
  return r;
}`.split('\n');
}

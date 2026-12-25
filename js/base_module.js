/*
  js/base_module.js

  BaseModule: the base class for all modules.
*/

class BaseModule {
  constructor(id, type, posX, posY, hue, sat, savedData = {}) {
    this.id = id;
    this.modType = type;
    this.posX = posX;
    this.posY = posY;
    this.hue = hue;
    this.sat = sat!=undefined ? sat : 50;
    this.zIndex = modules.length + 1;
    this.div = null;
    this.inputs = [];
    this.outputs = [];
    this.updateFrame = null;
    this.modulationNodes = new Map();
    this.dropCircles = new Map(); // Map<targetId, dropCircle> e.g., '1:frequency:sum' -> circle
    this.parameterNodes = new Map(); // Map<id:param, { constantNode, gainNode }>
    this.isMinimized = savedData.isMinimized !== undefined ? savedData.isMinimized : false; 
  }

  sliderToValue(sliderValue, rangeArray, valueArray) {
    sliderValue = Math.max(0, Math.min(1, sliderValue));
    for (let i = 0; i < rangeArray.length - 1; i++) {
      if (sliderValue >= rangeArray[i] && sliderValue <= rangeArray[i + 1]) {
        const t = (sliderValue - rangeArray[i]) / (rangeArray[i + 1] - rangeArray[i]);
        return valueArray[i] + t * (valueArray[i + 1] - valueArray[i]);
      }
    }
    return valueArray[valueArray.length - 1];
  }

  valueToSlider(value, rangeArray, valueArray) {
    for (let i = 0; i < valueArray.length - 1; i++) {
      if ((value >= valueArray[i] && value <= valueArray[i + 1]) || 
          (value <= valueArray[i] && value >= valueArray[i + 1])) {
        const t = (value - valueArray[i]) / (valueArray[i + 1] - valueArray[i]);
        return rangeArray[i] + t * (rangeArray[i + 1] - rangeArray[i]);
      }
    }
    return value >= valueArray[valueArray.length - 1] ? 1 : 0;
  }

  createModuleGui(title) {
    this.div = document.createElement('div');
    this.div.className = 'module';
    this.div.id = `module-${this.id}`;
    this.div.style.setProperty('--module-hue', this.hue);
    this.div.style.setProperty('--module-sat', this.sat);
    this.div.classList.toggle('minimized', this.isMinimized);
    
    this.div.style.left = `${this.posX}px`;
    this.div.style.top = `${this.posY}px`;
    this.div.style.zIndex = this.zIndex;

    const topContainer = document.createElement('div');
    topContainer.className = 'module-top-container';

    const audioInputContainer = document.createElement('div');
    audioInputContainer.className = 'audio-input-container';
    this.audioInputContainer = audioInputContainer;
    topContainer.appendChild(audioInputContainer);

    this.header = document.createElement('div');
    this.header.className = 'module-header';
    
    this.minimizeButton = document.createElement('button');    
    this.minimizeButton.innerHTML = `<i class="material-icons">${this.isMinimized ? 'keyboard_arrow_up' : 'keyboard_arrow_down'}</i>`;    
    this.minimizeButton.className = 'minimize';
    this.minimizeButton.classList.toggle('minimized', this.isMinimized);
    this.minimizeButton.onmousedown = (e) => {  e.stopPropagation();  };
    this.minimizeButton.onclick = () => this.toggleMinimize();
    this.header.appendChild(this.minimizeButton);

    const titleEl = document.createElement('h3');
    //titleEl.textContent = `${this.id} ${title}`;
    titleEl.textContent = `${title.toUpperCase()}`;
    this.header.appendChild(titleEl);
    topContainer.appendChild(this.header);
    
    const deleteButton = document.createElement('button');
    deleteButton.innerHTML = 'X';
    deleteButton.className = 'delete';
    deleteButton.onmousedown = (e) => {  e.stopPropagation();  };
    deleteButton.onclick = () => {
      if (deleteButton.textContent === 'X') {
        deleteButton.textContent = '??';
        deleteButton.classList.add('confirm');
      } else {
        deleteModule(this.id);
      }
    };
    deleteButton.addEventListener('mouseleave', () => {
      if (deleteButton.textContent === '??') {
        deleteButton.textContent = 'X';
        deleteButton.classList.remove('confirm');
      }
    });
    this.header.appendChild(deleteButton);

    this.div.appendChild(topContainer);
    
    const outputContainer = document.createElement('div');
    outputContainer.className = 'output-container';
    this.headerOutputContainer = outputContainer;
    topContainer.appendChild(outputContainer);    

    return this.div;
  }

  addAudioInput(options = {}) {
    const { id = `${this.id}:audio`, container = this.audioInputContainer } = options;
    this.createInputCircle({
      id,
      container,
      storageKey: id.split(':')[1] + 'Drop',
      options: { className: 'drop-circle sum', extraClasses: [] }
    });
  }

  createInputCircle({ id, container = null, storageKey = null, storeInMap = true, options = {} }) {
    const isAudio = id.endsWith('audio');
    const circles = [];

    if (isAudio) {
      // Single circle for audio inputs (sum only)
      const dropCircle = document.createElement('div');
      dropCircle.className = 'drop-circle sum';
      dropCircle.dataset.target = `${id}:sum`;
      if (options.extraClasses) {
        dropCircle.classList.add(...options.extraClasses);
      }
      dropCircle.dataset.mode = 'sum';
      if (container) container.appendChild(dropCircle);
      if (storeInMap && this.dropCircles) {
        this.dropCircles.set(`${id}:sum`, dropCircle);
      }
      circles.push(dropCircle);
    } else {
      // Two circles for parameter inputs: sum and mod
      ['sum', 'mod'].forEach(mode => {
        const dropCircle = document.createElement('div');
        dropCircle.className = `drop-circle ${mode}`;
        dropCircle.dataset.target = `${id}:${mode}`;
        dropCircle.dataset.mode = mode;
        if (container) container.appendChild(dropCircle);
        if (storeInMap && this.dropCircles) {
          this.dropCircles.set(`${id}:${mode}`, dropCircle);
        }
        circles.push(dropCircle);
      });
    }
    
    circles.forEach(dropCircle => {
      dropCircle.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropCircle.classList.add('drag-over');
      });

      dropCircle.addEventListener('dragleave', () => {
        dropCircle.classList.remove('drag-over');
      });

      dropCircle.addEventListener('drop', (e) => {
        e.preventDefault();
        dropCircle.classList.remove('drag-over');
      });
    });

    return circles;
  }

  createOutputCircles(outputs) {
    const container = this.headerOutputContainer;
    container.className = 'output-container';
    outputs.forEach(({ id, label }, index) => {
      this.createOutputCircle({ id, label, container, index });
    });
    return container;
  }
  
  createOutputCircle({ id, label, container, index }) {
    const dragCircle = document.createElement('div');
    dragCircle.className = `drag-circle`;
    dragCircle.textContent = label;
    dragCircle.dataset.source = id;
    container.appendChild(dragCircle);
    this[id.split(':')[1] + 'Drag'] = dragCircle;
    return dragCircle;
  }

  createSlider({ id, rangeArray, valueArray, value, unit, hasDropCircle = true, paramName = '' }) {
    const container = document.createElement('div');
    container.className = 'slider-container';

    if (hasDropCircle) {
      this.parameterNodes.set(id, {
        constantNode: null,
        gainNode: null
      });
      this.createInputCircle({ id, container });
    }

    if (paramName) {
      const label = document.createElement('span');
      label.textContent = paramName.toUpperCase();
      container.appendChild(label);
    }

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = 0;
    slider.max = 1;
    slider.step = 0.001;
    slider.value = this.valueToSlider(value, rangeArray, valueArray);
    container.appendChild(slider);

    const valueInput = document.createElement('input');
    valueInput.type = 'text';
    valueInput.value = formatDisplayNumber(value);
    container.appendChild(valueInput);
    this[id.split(':')[1] + 'Input'] = valueInput;

    this.div.appendChild(container);

    return { container, slider, valueInput };
  }

  createSelect({ id, options, selectedValue, containerClass = 'slider-container', hasDropCircle = false, container }) {
    const givenContainer = container != undefined;
    if (!givenContainer) {
      container = document.createElement('div');
      container.className = containerClass;
    }

    if (hasDropCircle) {
      this.createInputCircle({ id, container });
    }

    const select = document.createElement('select');
    options.forEach(opt => {
      const option = document.createElement('option');
      option.value = opt.value;
      option.textContent = opt.label || opt.value.charAt(0).toUpperCase() + opt.value.slice(1);
      if (opt.value === selectedValue) option.selected = true;
      select.appendChild(option);
    });

    container.appendChild(select);
    if (!givenContainer) {
      this.div.appendChild(container);
    }

    return { container, select };
  }

  createText({ id, value, width = '30px', paramName = '', containerClass = 'slider-container', container }) {
    const givenContainer = container != undefined;
    if (!givenContainer) {
      container = document.createElement('div');
      container.className = containerClass;
    }

    if (paramName) {
      const label = document.createElement('span');
      label.textContent = paramName.toUpperCase();
      container.appendChild(label);
    }

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'text-input';
    input.value = value;
    input.style.width = width;
    container.appendChild(input);

    if (!givenContainer) {
      this.div.appendChild(container);
    }

    return { container, input };
  }

  initializeAudio(audioCtx) {
    // called once per create per audioContext start
    
    this.parameterNodes.forEach((param, id) => {
      //for each param create a pass-through constant and gain
      //  const is used for sum input controls
      //  gain is used for modulation (multiplied)
      const [_, paramName] = id.split(':');
      
      const constantNode = audioCtx.createConstantSource();      
      constantNode.offset.value = this[paramName];
      constantNode.start();
     
      const gainNode = audioCtx.createGain();
      gainNode.gain.value = 1;
      
      constantNode.connect(gainNode);
      
      param.constantNode = constantNode;
      param.gainNode = gainNode;
    });

    // Expand inputs to include sum and mod variants
    this.inputs = this.inputs.flatMap(input => {
      if (input.id.endsWith('audio')) {
        return [{ id: `${input.id}:sum`, nodeOrParam: input.nodeOrParam }];
      }
      return [
        { id: `${input.id}:sum`, nodeOrParam: input.nodeOrParam },
        { id: `${input.id}:mod`, nodeOrParam: input.nodeOrParam }
      ];
    });
  }

  connectNodes(connections, modules) {
    // called after initializeAudio and any time connections change
    
    if(!audioCtx){ return; }
    
    //disconnect all old
    this.outputs.forEach(output => output.node?.disconnect());
    this.parameterNodes.forEach(param => {
      param.gainNode?.disconnect();          
    });
    this.modulationNodes.forEach(node => node.disconnect());
    this.modulationNodes.clear();
    
    //connect internal mod's gains to all params
    const moduleInputs = this.inputs;
    this.parameterNodes.forEach((paramNode, paramId) => {
      const [, param] = paramId.split(':');
      const input = moduleInputs.find(inp => inp.id === `${this.id}:${param}:sum`);
      if (paramNode.gainNode && input?.nodeOrParam) {
        const isModulated = Array.from(connections.values()).some(dests =>
          dests.some(dest => dest === `${this.id}:${param}:mod` && !mutes.includes(dest))
        );
        if (!isModulated) {
          paramNode.gainNode.gain.value = 1;
        }
        paramNode.gainNode.connect(input.nodeOrParam);
      }
    });
    
    //connect up inputs
    this.outputs.forEach(output => {
      const sourceId = output.id;
      const destinations = connections.get(sourceId) || [];
      destinations.forEach(destination => {        
        // Skip if source or destination is muted
        if (mutes.includes(`${sourceId}:out`) || mutes.includes(destination)) {
          return;
        }
        const [targetId, param, mode = 'sum'] = destination.split(':');        
        const targetModule = modules.find(mod => mod.id === parseInt(targetId));
        if (targetModule) {
          const input = targetModule.inputs.find(inp => inp.id === destination);
          if (param.endsWith('audio') && input?.nodeOrParam) {
            // Directly connect audio inputs without modulation
            output.node.connect(input.nodeOrParam);
          } else {
            // Handle parameter modulation
            const paramNode = targetModule.parameterNodes.get(`${targetId}:${param}`);
            if (paramNode && input?.nodeOrParam) {
              if (mode === 'sum') {                    
                output.node.connect(paramNode.constantNode.offset);
              } else if (mode === 'mod') {
                paramNode.gainNode.gain.value=0;
                output.node.connect(paramNode.gainNode.gain);
              }                  
            }
          }
        }
      });
    });
  }
  
  updateUI() {
    this.dropCircles.forEach((dropCircle, targetId) => {
      const isConnected = Array.from(connections.values()).some(dests => dests.includes(targetId));
      dropCircle.classList.toggle('connected', isConnected);
      dropCircle.classList.toggle('muted', mutes.includes(targetId));
    });
    this.outputs.forEach(output => {
      const sourceId = output.id;
      const dragCircle = this.div.querySelector(`.drag-circle[data-source="${sourceId}"]`);
      if (dragCircle) {
        dragCircle.classList.toggle('connected', connections.has(sourceId));
        dragCircle.classList.toggle('muted', mutes.includes(`${sourceId}:out`));
      }
    });
  }

  toggleMinimize(on) {
    this.isMinimized = on!=undefined ? on : !this.isMinimized;
    const shouldMinimize = this.isMinimized || allMinimized;
    this.updateToMinimize(shouldMinimize);
    saveSettings();
  }
  
  updateToMinimize(shouldMinimize){
    this.div.classList.toggle('minimized', shouldMinimize);
    this.minimizeButton.innerHTML = `<i class="material-icons">${this.isMinimized ? 'keyboard_arrow_up' : 'keyboard_arrow_down'}</i>`;  
    this.minimizeButton.classList.toggle('minimized', shouldMinimize);
    redrawConnectionLines();
  }
  
  destroy() {
    this.destroyAudio();
    this.removeDocumentListeners();
    if (this.updateFrame) {
      cancelAnimationFrame(this.updateFrame);
      this.updateFrame = null;
    }
    if (this.div) {
      this.div.remove();
      this.div = null;
    }
    this.dropCircles.clear();
    this.parameterNodes.clear();
    this.modulationNodes.clear();
  }

  // subclasses store their document-level listeners here as [type, handler] pairs
  removeDocumentListeners() {
    (this.documentListeners || []).forEach(([type, handler]) => document.removeEventListener(type, handler));
    this.documentListeners = [];
  }

  destroyAudio() {
    ['node', 'analyser', 'gainNode'].forEach(prop => {
      if (this[prop]) {
        this[prop].stop?.();
        this[prop].disconnect?.();
      }
    });
    this.parameterNodes.forEach(param => {
      param.constantNode?.stop();
      param.constantNode?.disconnect();
      param.gainNode?.disconnect();
    });
    this.modulationNodes.forEach(node => {
      node.disconnect?.();
      node.stop?.();
    });
    this.modulationNodes.clear();
  }

  serialize() {
    return {
      id: this.id,
      modType: this.modType,
      posX: this.posX,
      posY: this.posY,
      hue: this.hue,
      isMinimized: this.isMinimized
    };
  }

  setupEventListeners() {

    this.header.addEventListener('mousedown', (e) => {
      this.div.classList.add('dragging');
      movingModule=this;
      const rect = this.div.getBoundingClientRect();
      this.dragstartX = e.clientX - rect.left;
      this.dragstartY = e.clientY - rect.top;
    });
    
    this.div.addEventListener('mousedown', (e) => {
      //bring to front if not already there
      if( this.zIndex >= modules.length-1 ){  return;  }
      const index = modules.findIndex(mod => mod.id === this.id);
      modules.splice(index, 1);
      modules.push(this);
      updateZIndex();
      saveSettings();
    });

    this.setupConnectionListeners();
  }
  
  setupSliderListener(slider, valueInput, paramKey, unit, callback=()=>{}, rangeArray, valueArray) {
    slider.addEventListener('input', (e) => {
      let sliderValue = parseFloat(slider.value);
      const isFine = e.shiftKey;
      const fineStep = parseFloat(slider.step) * (isFine ? 0.1 : 1);
      sliderValue = Math.round(sliderValue / fineStep) * fineStep;
      sliderValue = Math.max(parseFloat(slider.min), Math.min(parseFloat(slider.max), sliderValue));
      
      const finalValue = this.sliderToValue(sliderValue, rangeArray, valueArray);
      this[paramKey] = finalValue;
      slider.value = sliderValue;
      valueInput.value = formatDisplayNumber(finalValue);
      
      // Update ConstantSourceNode
      const paramNode = this.parameterNodes.get(`${this.id}:${paramKey}`);
      if (paramNode?.constantNode) {
        paramNode.constantNode.offset.setValueAtTime(finalValue, audioCtx.currentTime);
      }
      
      callback();
      saveSettings();
    });

    slider.addEventListener('wheel', (e) => {
      e.preventDefault();
      const isShift = e.shiftKey;
      const direction = e.deltaY < 0 ? 1 : -1;
      
      let currentValue = this[paramKey];
      const absValue = Math.abs(currentValue);
      let order = absValue === 0 ? 1 : Math.pow(10, Math.floor(Math.log10(absValue)));
      
      let step = order / 100;
      if (isShift) {
        step = order / 10;
      }
      
      let newValue = currentValue + direction * step;
      const decimals = order < 1 ? Math.ceil(-Math.log10(order)) + 2 : 2;
      newValue = Number(newValue.toFixed(decimals));
      
      const minValue = Math.min(...valueArray);
      const maxValue = Math.max(...valueArray);
      newValue = Math.max(minValue, Math.min(maxValue, newValue));
      
      this[paramKey] = newValue;
      slider.value = this.valueToSlider(newValue, rangeArray, valueArray);
      valueInput.value = formatDisplayNumber(newValue);
      
      // Update ConstantSourceNode
      const paramNode = this.parameterNodes.get(`${this.id}:${paramKey}`);
      if (paramNode?.constantNode) {
        paramNode.constantNode.offset.setValueAtTime(newValue, audioCtx.currentTime);
      }
      
      callback();
      saveSettings();
    });
    
     const handleValueInput = () => {
      let finalValue = parseFloat(valueInput.value);
      if (isNaN(finalValue)) {
        finalValue = this[paramKey];
      }
      const minValue = Math.min(...valueArray);
      const maxValue = Math.max(...valueArray);
      finalValue = Math.max(minValue, Math.min(maxValue, finalValue));
      
      this[paramKey] = finalValue;
      slider.value = this.valueToSlider(finalValue, rangeArray, valueArray);
      valueInput.value = formatDisplayNumber(finalValue);
      
      // Update ConstantSourceNode
      const paramNode = this.parameterNodes.get(`${this.id}:${paramKey}`);
      if (paramNode?.constantNode) {
        paramNode.constantNode.offset.setValueAtTime(finalValue, audioCtx.currentTime);
      }
      
      callback();
      saveSettings();
    };
    
    valueInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        valueInput.blur();
      }
    });

    valueInput.addEventListener('blur', () => {
      handleValueInput();
    });

    
  }

  setupTextListener(input, paramKey, validateCallback = (value)=>value, callback = ()=>{}) {
    const handleInput = () => {
      let value = parseFloat(input.value);
      const validatedValue = validateCallback(value);

      if (isNaN(validatedValue)) {
        input.value =  this[paramKey];
      } else
      if( validatedValue != this[paramKey] ){
        this[paramKey] = validatedValue;
        input.value = validatedValue;
        
        // Update ConstantSourceNode if applicable
        const paramNode = this.parameterNodes.get(`${this.id}:${paramKey}`);
        if (paramNode?.constantNode) {
          paramNode.constantNode.offset.setValueAtTime(validatedValue, audioCtx.currentTime);
        }

        callback();
        saveSettings();
      }
    };

    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        input.blur();
      }
    });

    input.addEventListener('blur', () => {
      handleInput();
    });
  }
  
  setupConnectionListeners() {
    const dragCircles = this.div.querySelectorAll('.drag-circle');
    dragCircles.forEach(dragCircle => {
      if (dragCircle.dataset.connectionListeners) {  return;  } // don't stack on rebuilds
      dragCircle.dataset.connectionListeners = '1';
      dragCircle.removeEventListener('mousedown', this.dragCircleStart);
      dragCircle.addEventListener('mousedown', (e) => {
         if (e.ctrlKey) {
          e.preventDefault();
          e.stopPropagation();
          const sourceId = dragCircle.dataset.source;
          this.deleteAllConnections(sourceId, null);
        }else
        if (e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          const sourceId = dragCircle.dataset.source;
          this.toggleConMute(`${sourceId}:out`, sourceId);
        } else {
          this.dragCircleStart.bind(this)(e);
        }
      });
      dragCircle.addEventListener('mouseenter', () => {        
        if (isCtrlPressed) {
          const sourceId = dragCircle.dataset.source;
          highlightConnectionLines(sourceId, null);
        }
      });
      dragCircle.addEventListener('mouseleave', () => {
        if (isCtrlPressed) {
          unhighlightConnectionLines();
        }
      });
    });
    
    const dropCircles = this.div.querySelectorAll('.drop-circle');
    dropCircles.forEach(dropCircle => {
      if (dropCircle.dataset.connectionListeners) {  return;  }
      dropCircle.dataset.connectionListeners = '1';
      dropCircle.removeEventListener('mousedown', this.dragCircleStart);
      dropCircle.addEventListener('mousedown', (e) => {
        if (e.ctrlKey) {
          e.preventDefault();
          e.stopPropagation();
          const targetId = dropCircle.dataset.target;
          this.deleteAllConnections(null, targetId);
        }else
        if (e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          const targetId = dropCircle.dataset.target;
          this.toggleConMute(targetId, targetId);
        }
      });
      dropCircle.addEventListener('mouseenter', () => {
        if (isCtrlPressed) {
          const targetId = dropCircle.dataset.target;
          highlightConnectionLines(null, targetId);
        }
      });
      dropCircle.addEventListener('mouseleave', () => {
        if (isCtrlPressed) {
          unhighlightConnectionLines();
        }
      });
    });
  }
  
  dragCircleStart(e) {
    const dragCircle = e.currentTarget;
    draggingConnection = dragCircle;
    dragCircle.classList.add('dragging');
    const rect = dragCircle.getBoundingClientRect();
    const gridRect = gridContainer.getBoundingClientRect();
    tempLine = createSvgLine(rect, rect, gridRect, this.hue, true);
    tempLine.classList.add('drawing');
    connectionLines.appendChild(tempLine);
  }

  toggleConMute(muteId, moduleId) {
    const index = mutes.indexOf(muteId);
    if (index === -1) {
      mutes.push(muteId);
    } else {
      mutes.splice(index, 1);
    }

    if (moduleId) {
      updateModule(moduleId);
    }

    // inputs also need all connecting outs to update
    const modulesToUpdate = new Set();
    for (const [sourceId, destinations] of connections.entries()) {
      if (destinations.includes(muteId)) {
        const sourceModuleId = parseInt(sourceId.split(':')[0]);
        modulesToUpdate.add(sourceModuleId);
      }
    }
    // muting/unmuting an output also changes what its destination modules receive
    if (muteId.endsWith(':out')) {
      (connections.get(muteId.slice(0, -4)) || []).forEach(dest => {
        modulesToUpdate.add(parseInt(dest.split(':')[0]));
      });
    }
    modulesToUpdate.forEach(modId => updateModule(modId.toString()));

    redrawConnectionLines();
    saveSettings();
  }
  
  deleteAllConnections(sourceId, targetId) {
    const modulesToUpdate = new Set();
    if (sourceId) {
      // Delete all connections from this source
      if (connections.has(sourceId)) {
        const destinations = connections.get(sourceId);
        destinations.forEach(dest => {
          const targetModuleId = parseInt(dest.split(':')[0]);
          modulesToUpdate.add(targetModuleId);
        });
        connections.delete(sourceId);
        modulesToUpdate.add(parseInt(sourceId.split(':')[0]));
      }
    }
    if (targetId) {
      // Delete all connections to this target
      for (const [srcId, destinations] of connections.entries()) {
        if (destinations.includes(targetId)) {
          const filteredDests = destinations.filter(dest => dest !== targetId);
          if (filteredDests.length === 0) {
            connections.delete(srcId);
          } else {
            connections.set(srcId, filteredDests);
          }
          modulesToUpdate.add(parseInt(srcId.split(':')[0]));
        }
      }
      modulesToUpdate.add(parseInt(targetId.split(':')[0]));
    }
    modulesToUpdate.forEach(modId => updateModule(modId.toString()));
    redrawConnectionLines();
    saveSettings();
  }
  
  updateParameter(paramKey, value, callback) {
    if (this[paramKey] === value) {  return;  } // Skip on no change
    this[paramKey] = value;
    const paramNode = this.parameterNodes.get(`${this.id}:${paramKey}`);
    if (paramNode?.constantNode) {
      paramNode.constantNode.offset.setValueAtTime(value, audioCtx.currentTime);
    }
    callback();
    saveSettings();
  }

}

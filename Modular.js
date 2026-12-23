/*
  Modular.js
  
  A modular synth.  The design philosophy is for all module to module connections to be handled with audio node connects.
  
  This was written with Javascript using only standard HTML libraries, specifically WebAudio.

*/

let audioCtx;

let modules = [];
const connections = new Map();
const mutes = []; 
  
let nextModuleId = 0;
let allMinimized = false; 

const minGridAreaWidth = 1400;
const minGridAreaHeight = 800;

let currentWorkName = localStorage.getItem('madulor_current_work') || 'a project';

const workNameInput = document.getElementById('workNameInput');
const workSelect = document.getElementById('workSelect');
const newWorkButton = document.getElementById('newWorkButton');
const deleteWorkButton = document.getElementById('deleteWorkButton');

const startButton = document.getElementById('startButton');

const modulesContainer = document.getElementById('modules');
const gridContainer = document.getElementById('gridContainer');
const connectionLines = document.getElementById('connectionLines');
const addModuleContainer = document.getElementById('addModuleContainer');

{  // modules
const isTypingTarget = (el) => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);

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

class MasterOutModule extends BaseModule {
  constructor(id, posX, posY, hue, sat, savedData = {}) {
    super(id, 'masterout', posX, posY, hue, sat, savedData);
    this.gain = savedData?.gain !== undefined ? parseFloat(savedData.gain) : 0.5;
    this.gainRangeArray = [0, 1];
    this.gainValueArray = [0, 1];
    this.createUI();
    this.setupEventListeners();    
  }

  createUI() {
    this.createModuleGui('Out');

    this.addAudioInput();

    this.pGain = this.createSlider({
      id: 'gain',
      rangeArray: this.gainRangeArray,
      valueArray: this.gainValueArray,
      value: this.gain,
      unit: '',
      hasDropCircle: false,
      paramName: 'gain'
    });
  }

  initializeAudio(audioCtx) {
    this.node = audioCtx.createGain();
    this.node.gain.value = this.gain;
    this.node.connect(audioCtx.destination);

    this.inputs = [
      { id: `${this.id}:audio`, nodeOrParam: this.node }
    ];
    this.outputs = [];        
    super.initializeAudio(audioCtx);        
  }	

  setupEventListeners() {
    super.setupEventListeners();
    this.setupSliderListener(
      this.pGain.slider,
      this.pGain.valueInput,
      'gain',
      '',
      ()=>{
        if( this.node && audioCtx ){
          this.node.gain.setValueAtTime(this.gain, audioCtx.currentTime);
        }
      },
      this.gainRangeArray,
      this.gainValueArray
    );
  }

  serialize() {
    return {
      ...super.serialize(),
      gain: this.gain
    };
  }
}

class VisualizerModule extends BaseModule {
  constructor(id, posX, posY, hue, sat, savedData = {}) {
    super(id, 'visualizer', posX, posY, hue, sat, savedData);
    this.isPaused = false;
    this.mode = savedData?.mode || 'oscilloscope';
    this.createUI();
    this.setupEventListeners();
  }

  createUI() {
    this.createModuleGui('Vis');

    const style = document.createElement('style');    
    this.div.appendChild(style);

    this.addAudioInput();

    const controlsContainer = document.createElement('div');
    controlsContainer.className = 'rando-controls-container';
    this.div.appendChild(controlsContainer);

    this.pMode = this.createSelect({
      id: 'mode',
      options: [
        { value: 'oscilloscope', label: 'Oscilloscope' },
        { value: 'spectrum', label: 'Spectrum' }
      ],
      selectedValue: this.mode,
      container: controlsContainer
    });

    const pauseButton = document.createElement('button');
    pauseButton.className = 'pause-toggle';
    this.pauseButton = pauseButton;
    this.togglePause(this.isPaused);
    controlsContainer.appendChild(pauseButton);	

    this.mmcInfo = document.createElement('div');
    this.mmcInfo.className = 'visualizer-minmax';
    this.mmcInfo.innerHTML = 'min > max';
    controlsContainer.appendChild(this.mmcInfo);

    const visContainer = document.createElement('div');	
    visContainer.className = 'visualizer-container';
    const canvas = document.createElement('canvas');
    canvas.className = 'visualizer-canvas';
    visContainer.appendChild(canvas);
    this.div.appendChild(visContainer);
    this.canvas = canvas;
  }

  initializeAudio(audioCtx) {
    this.analyser = audioCtx.createAnalyser();
    this.analyser.fftSize = 2048;
    
    this.inputs = [
      { id: `${this.id}:audio`, nodeOrParam: this.analyser }
    ];
    this.outputs = [];        
    super.initializeAudio(audioCtx);
    
    this.startVisualizer();
  }

  startVisualizer() {
    // stop the previous draw loop so mode switches don't stack loops
    this.vizLoopId = (this.vizLoopId || 0) + 1;
    if (this.updateFrame) {
      cancelAnimationFrame(this.updateFrame);
      this.updateFrame = null;
    }
    if (this.mode === 'oscilloscope') {
      this.startOscilloscopeVisualizer();
    } else {
      this.startSpectrumVisualizer();
    }
  }

  startOscilloscopeVisualizer() {        
    const ctx = this.canvas.getContext('2d');
    this.analyser.fftSize = 2048;
    const bufferLength = this.analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    
    const ypad = 3;
    const width = this.canvas.width;
    const height = this.canvas.height - ypad * 2;

    const loopId = this.vizLoopId;
    const draw = () => {
      if (loopId !== this.vizLoopId) return;
      this.updateFrame = requestAnimationFrame(draw);
      if (this.isPaused) return;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, width, height + ypad * 2);

      ctx.strokeStyle = '#333333';
      ctx.beginPath();
      for (let x = 0; x <= width; x += width / 5) {
        ctx.moveTo(x, ypad);
        ctx.lineTo(x, height);
      }
      for (let y = ypad; y <= height; y += height / 4) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();

      if (this.inputs.length === 0 || !this.analyser) return;
      
      let minValue = Infinity;
      let maxValue = -Infinity;

      const bufferLength = this.analyser.fftSize;
      const dataArray = new Float32Array(bufferLength);
      this.analyser.getFloatTimeDomainData(dataArray);

      ctx.strokeStyle = `hsl(${this.hue}, 60%, 60%)`;
      ctx.beginPath();
      for (let i = 0; i < bufferLength; i++) {
        const v =  dataArray[i];
        const x = (i / bufferLength) * width;
        const y = ypad + ((1-v) / 2) * height;
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
        minValue = Math.min(minValue, v);
        maxValue = Math.max(maxValue, v);            
      }
      ctx.stroke();
      
      this.mmcInfo.innerHTML = `${minValue.toFixed(2)} > ${maxValue.toFixed(2)}`;
    };
    draw();
  }

  startSpectrumVisualizer() {
    const ctx = this.canvas.getContext('2d'); 
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant=.6;
    this.analyser.minDecibels = -100;
    this.analyser.maxDecibels = -20;
    const bufferLength = this.analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    
    const ypad = 3;
    const width = this.canvas.width;
    const height = this.canvas.height - ypad * 2;

    const sampleRate = audioCtx ? audioCtx.sampleRate : 44100;
    const nyquist = sampleRate / 2;
    const binWidth = nyquist / bufferLength; // Approx 21.53 Hz per bin
    const minFreq = 32;
    const maxFreq = 4800;
    const startBin = Math.ceil(minFreq / binWidth);
    const endBin = Math.floor(maxFreq / binWidth);
    const numBins = endBin - startBin + 1;

    const loopId = this.vizLoopId;
    const draw = () => {
      if (loopId !== this.vizLoopId) return;
      this.updateFrame = requestAnimationFrame(draw);
      if (this.isPaused) return;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, width, height + ypad * 2);

      ctx.strokeStyle = '#333333';
      ctx.beginPath();
      for (let x = 0; x <= width; x += width / 5) {
        ctx.moveTo(x, ypad);
        ctx.lineTo(x, height);
      }
      for (let y = ypad; y <= height; y += height / 4) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();

      if (this.inputs.length === 0 || !this.analyser) return;

      this.analyser.getByteFrequencyData(dataArray);
      
      const barWidth = width / numBins; // Scale to audible bins
      let maxValue = 0;

      for (let i = startBin; i <= endBin; i++) {
        const ht = (dataArray[i] / 255)**3;
        const barHeight = ht * height;
        const t = ((i - startBin) / numBins);
        const x = t * width;
        const hue = (1-t) * 280;
        const sat = 30+(dataArray[i] / 255)*70;
        ctx.fillStyle = `hsl(${hue}, ${40+ht*60}%, ${20+ht*40}%)`;
        ctx.fillRect(x+1, height + ypad - barHeight, barWidth-2, barHeight);
        maxValue = Math.max(maxValue, dataArray[i]);
      }

      this.mmcInfo.innerHTML = `Peak: ${(maxValue / 255).toFixed(2)}`;
    };
    draw();
  }

  togglePause(paused) {
    this.isPaused = paused != undefined ? paused : !this.isPaused;
    this.pauseButton.innerHTML = this.isPaused ? '<i class="material-icons">play_arrow</i>' : '<i class="material-icons">pause</i>';
    this.pauseButton.classList.toggle('active', this.isPaused);
  }

  setupEventListeners() {
    super.setupEventListeners();
    this.pauseButton.addEventListener('click', () => {
      this.togglePause();
    });
    this.pMode.select.addEventListener('change', () => {
      this.mode = this.pMode.select.value;
      this.startVisualizer();
      saveSettings();
    });
  }

  destroyAudio() {
    if (this.analyser) {
      this.analyser.disconnect();
    }
    this.vizLoopId = (this.vizLoopId || 0) + 1;
    if (this.updateFrame) {
      cancelAnimationFrame(this.updateFrame);
      this.updateFrame = null;
    }
    super.destroyAudio();
  }

  serialize() {
    return {
      ...super.serialize(),
      mode: this.mode
    };
  }
}

class KeyboardModule extends BaseModule {
  constructor(id, posX, posY, hue, sat, savedData = {}) {
    super(id, 'keyboard', posX, posY, hue, sat, savedData);
    this.activeNote = null;
    this.isMouseDown = false;
    this.isHold = savedData?.isHold !== undefined ? savedData?.isHold : false;
    this.midiOn = savedData?.midiOn !== undefined ? savedData?.midiOn : true;
    this.rootOffset = savedData?.rootOffset !== undefined ? parseFloat(savedData.rootOffset) : -7;
    this.lastNote = savedData?.lastNote !== undefined ? parseFloat(savedData.lastNote) : 13;
    this.updateNotes();
    this.createUI();    
    this.setupEventListeners();
    
    this.keyToNoteOffset = {
      'c': 0,  // Root note (white)
      'v': 2,  // D (white)
      'b': 4,  // E (white)
      'n': 5,  // F (white)
      'm': 7,  // G (white)
      ',': 9,  // A (white)
      '.': 11, // B (white)
      '/': 12, // C (white, octave above)
      'x': -2, // B (white, below root)
      'z': -4, // A (white, two below root)
      's': 1,  // C# (black)
      'f': 3,  // D# (black)
      'g': 6,  // F# (black)
      'j': 8,  // G# (black)
      'k': 10  // A# (black)
    };
    this.pressedKeys = [];
    this.pitchBendCents = 0;
    this.glideTime = 0;
  }
  
  updateNotes() {
    const isBlack = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0];
    this.notes = [];
    for (let i = this.rootOffset; i < this.lastNote; i++) {
      this.notes.push({
        offsetNote: i,
        isBlack: isBlack[mod(i, isBlack.length)] === 1
      });
    }
  }
  
  addKeyPress( offsetNote, velocity ) {
    if (this.pressedKeys.findIndex(entry => entry.offsetNote === offsetNote) === -1) {
      this.pressedKeys.push({ offsetNote, velocity });
    }
    this.updateActiveNote();
  }
    
  getNoteIndexByOffset(offset) {
    return this.notes.findIndex(note => note.offsetNote === offset);
  }

  createUI() {
    this.createModuleGui('Keys');
    
    this.div.classList.add('note-module');
    
    const controlsContainer = document.createElement('div');
    controlsContainer.className = 'rando-controls-container';
    
    this.rootOffsetInput = this.createText({
      id: `${this.id}:rootOffset`,
      value: this.rootOffset,
      width: '30px',
      container: controlsContainer,
    }).input;

    this.lastNoteInput = this.createText({
      id: `${this.id}:lastNote`,
      value: this.lastNote,
      width: '30px',
      container: controlsContainer,
    }).input;       

    this.holdButton = document.createElement('button');
    this.holdButton.className = 'hold-toggle';
    this.holdButton.textContent = 'Hold';
    this.holdButton.classList.toggle('active', this.isHold);
    controlsContainer.appendChild(this.holdButton);
    
    this.midiButton = document.createElement('button');
    this.midiButton.className = 'midi-toggle';
    this.midiButton.textContent = 'MIDI';    
    controlsContainer.appendChild(this.midiButton);

    this.div.appendChild(controlsContainer);

    this.drawKeyboard(this.isMinimized);

    this.createOutputCircles([
      { id: `${this.id}:frequency`, label: 'T' },
      { id: `${this.id}:gate`, label: 'G' }
    ]);
  }
  
  drawKeyboard(shouldMinimize) {
    const existingKeyboard = this.div.querySelector('.keyboard-container');
    if (existingKeyboard) {
      existingKeyboard.remove();
    }

    const keyboardContainer = document.createElement('div');
    keyboardContainer.className = 'keyboard-container';

    const whiteKeys = this.notes.filter(note => !note.isBlack);
    const whiteKeyWidth = shouldMinimize ? 17 : 22;
    whiteKeys.forEach((note, index) => {
      const key = document.createElement('div');
      key.className = 'key';
      key.dataset.offsetNote = note.offsetNote;
      key.style.width = `${whiteKeyWidth}px`;
      keyboardContainer.appendChild(key);
      this[`key_${note.offsetNote}`] = key;
    });

    const blackKeys = this.notes.filter(note => note.isBlack);
    const blackKeyWidth = shouldMinimize ? 10 : 12;
    blackKeys.forEach((note, index) => {
      const key = document.createElement('div');
      key.className = 'key black';
      key.dataset.offsetNote = note.offsetNote;
      key.style.width = `${blackKeyWidth}px`;
      let whiteKeyIndex = whiteKeys.findIndex(wn => wn.offsetNote > note.offsetNote);
      whiteKeyIndex = whiteKeyIndex === -1 ? whiteKeys.length : whiteKeyIndex;
      const leftOffset = whiteKeyIndex * whiteKeyWidth - blackKeyWidth / 2;
      key.style.left = `${leftOffset}px`;
      keyboardContainer.appendChild(key);
      this[`key_${note.offsetNote}`] = key;
    });

    this[`key_0`].classList.add('root');

    this.div.appendChild(keyboardContainer);

    // Re-attach event listeners to new keys
    const keys = keyboardContainer.querySelectorAll('.key');
    keys.forEach(key => {
      key.addEventListener('mousedown', (e) => {
        e.preventDefault();
        this.isMouseDown = true;
        const offsetNote = parseFloat(key.dataset.offsetNote);
        this.pressedKeys = [];
        this.addKeyPress(offsetNote, 127);
      });

      key.addEventListener('mouseenter', () => {
        if (this.isMouseDown) {
          const offsetNote = parseFloat(key.dataset.offsetNote);
          this.pressedKeys = [];
          this.addKeyPress(offsetNote, 127);
        }
      });
    });
    redrawConnectionLines();
  }

  initializeAudio(audioCtx) {
    this.detuneNode = audioCtx.createConstantSource();
    this.detuneNode.offset.value = 0;
    this.detuneNode.start();

    this.gateNode = audioCtx.createConstantSource();
    this.gateNode.offset.value = 0;
    this.gateNode.start();

    this.initMidi();
    
    this.inputs = [];
    this.outputs = [
      { id: `${this.id}:frequency`, node: this.detuneNode },
      { id: `${this.id}:gate`, node: this.gateNode }
    ];        
    super.initializeAudio(audioCtx);
  }

  updateOutputs() {
    if (!this.detuneNode || !this.gateNode) return;

    if (this.activeNote) {
      // pitch plus MIDI pitch bend (+/- 2 semitones)
      const cents = this.activeNote.offsetNote * 100 + (this.pitchBendCents || 0);
      this.detuneNode.offset.setValueAtTime( cents, audioCtx.currentTime );
      this.gateNode.offset.setValueAtTime(1, audioCtx.currentTime);
    } else {
      this.gateNode.offset.setValueAtTime(0, audioCtx.currentTime);
    }
    
    this.midiButton.classList.toggle('note-on', this.activeNote!=null);
  }

  setupEventListeners() {
    super.setupEventListeners();

    this.div.addEventListener('mouseup', () => {
      this.isMouseDown = false;
      if (!this.isHold) {
        this.pressedKeys = [];
        this.updateActiveNote();
      }
    });

    this.div.addEventListener('mouseleave', () => {
      if (!this.isHold) {
        this.isMouseDown = false;
        this.pressedKeys = [];
        this.updateActiveNote();
      }
    });

    this.holdButton.addEventListener('click', () => {
      this.toggleHold();
      if (!this.isHold && !this.isMouseDown) {
        this.pressedKeys = [];
        this.updateActiveNote();
      }
    });
    
    this.midiButton.addEventListener('click', () => {
      this.toggleMidi();
    });
    
    this.setupTextListener(
      this.rootOffsetInput,
      'rootOffset',
      (value) => {
          return clamp( value, -72, 0 );
      },  
      () => {
        this.rootOffset = Math.min( this.rootOffset, this.lastNote-1 );
        this.updateNotes();
        this.drawKeyboard(this.isMinimized);
        this.clearOutOfRangeNotes();
      }
    );

    this.setupTextListener(
      this.lastNoteInput,
      'lastNote',
      (value) => {
          return clamp( value, 5, 72 );
      },
      () => {
        this.updateNotes();
        this.drawKeyboard(this.isMinimized);
        this.clearOutOfRangeNotes();
      }
    );
    
    this.documentListeners = this.documentListeners || [];
    this.onDocKeyDown = (e) => {
      if (e.repeat) return;
      if (isTypingTarget(e.target)) return;
      const key = e.key.toLowerCase();
      if (this.keyToNoteOffset[key] === undefined) return;

      e.preventDefault();
      this.addKeyPress(this.keyToNoteOffset[key], 127);
    };
    document.addEventListener('keydown', this.onDocKeyDown);
    this.documentListeners.push(['keydown', this.onDocKeyDown]);

    this.onDocKeyUp = (e) => {
      if (isTypingTarget(e.target)) return;
      const key = e.key.toLowerCase();
      if (this.keyToNoteOffset[key] === undefined) return;

      e.preventDefault();
      const offsetNote = this.keyToNoteOffset[key];
      this.pressedKeys = this.pressedKeys.filter(entry => entry.offsetNote !== offsetNote);
      this.updateActiveNote();
    };
    document.addEventListener('keyup', this.onDocKeyUp);
    this.documentListeners.push(['keyup', this.onDocKeyUp]);
  }

  // after the low/high note range changes, drop pressed notes that are no longer on the keyboard
  clearOutOfRangeNotes() {
    this.pressedKeys = this.pressedKeys.filter(entry =>
      entry.offsetNote >= this.rootOffset && entry.offsetNote < this.lastNote);
    this.updateActiveNote();
  }

  updateActiveNote() {
    const keys = this.div.querySelectorAll('.key');
    keys.forEach(key => {
      key.classList.remove('active');
      key.classList.remove('pressed');
    });

    if (this.pressedKeys.length === 0) {
      this.activeNote = null;
      this.updateOutputs();
      return;
    }

    this.pressedKeys.forEach(entry => {
      const noteIndex = this.getNoteIndexByOffset(entry.offsetNote);
      if (noteIndex !== -1) {
        const keyElement = this[`key_${this.notes[noteIndex].offsetNote}`];
        if (keyElement) {
          keyElement.classList.add('pressed');
        }
      }
    });

    const latestEntry = this.pressedKeys[this.pressedKeys.length - 1];
    this.activeNote = { offsetNote: latestEntry.offsetNote, velocity: latestEntry.velocity };
    const noteIndex = this.getNoteIndexByOffset(latestEntry.offsetNote);
    if (noteIndex !== -1) {
      const keyElement = this[`key_${this.notes[noteIndex].offsetNote}`];
      if (keyElement) {
        keyElement.classList.add('active');
      }
    }
    this.updateOutputs();
  }
  
  toggleHold() {
    this.isHold = !this.isHold;
    this.holdButton.classList.toggle('active', this.isHold);
    saveSettings();
  }

  initMidi() {
    if (navigator.requestMIDIAccess) {
      navigator.requestMIDIAccess({ sysex: false }).then(
        (midiAccess) => {
          const updateMidiButton = () => {
            const hasInputs = midiAccess.inputs.size > 0;
            this.midiButton.classList.toggle('available', hasInputs);
            this.midiButton.classList.toggle('off', !this.midiOn && hasInputs);
            
            const inputs = midiAccess.inputs.values();
            for (let input of inputs) {
              input.onmidimessage = this.handleMIDIMessage.bind(this);
            }
          };

          updateMidiButton();
          midiAccess.onstatechange = () => updateMidiButton();
        }, 
        () => {
          this.midiButton.classList.toggle('unavailable', true);
        }
      );
    } else {
      this.midiButton.classList.toggle('unavailable', true);
    }
  }
  
  toggleMidi() {
    this.midiOn = !this.midiOn;
    this.midiButton.classList.toggle('off', !this.midiOn);
    saveSettings();
  }

  handleMIDIMessage(message) {
    if( !this.midiOn ){  return;  }
    console.log(`MIDI Message: Command=${message.data[0]}, Data1=${message.data[1]}, Data2=${message.data[2]}`);
    const command = message.data[0];
    const note = message.data[1];
    const velocity = message.data[2];

    let channel;
    if (command >= 144 && command <= 159) {
      channel = (command - 144) + 1; // Note On
      if (velocity > 0) {
        this.midiNoteOn(note, velocity, channel);
      } else {
        this.midiNoteOff(note, channel);
      }
    } else if (command >= 128 && command <= 143) {
      channel = (command - 128) + 1; // Note Off
      this.midiNoteOff(note, channel);
    } else if (command >= 224 && command <= 239) {
      const pitchBendValue = (message.data[2] << 7) + message.data[1]; // Combine MSB and LSB
      channel = (command - 224) + 1; // Pitch Bend
      this.midiPitchBend(pitchBendValue, channel);
    }
  }
  
  midiNoteOn(note, velocity, channel) {
    const offsetNote = note - 60;  //C4 = 0;
    this.addKeyPress(offsetNote, velocity);
    //const baseDetune = (note - 69) * 100;
    //const effectiveGlideTime = this.pressedKeys.length > 1 ? glideTime : smallAudioTime;
    //const playGain = 0.1 + (velocity / 127) * 0.8;
  }

  midiNoteOff(note, channel) {
    const offsetNote = note - 60; // C4 = 0;
    this.pressedKeys = this.pressedKeys.filter(item => item.offsetNote !== offsetNote);
    this.updateActiveNote();    
  }

  midiPitchBend(pitchBendValue, channel) {
    // 0..16383, center 8192 -> -200..+200 cents
    this.pitchBendCents = ((pitchBendValue / 16383) * 400) - 200;
    this.updateOutputs();
  }
  
  destroyAudio() {
    if (this.detuneNode) {
      this.detuneNode.stop();
      this.detuneNode.disconnect();
    }
    if (this.gateNode) {
      this.gateNode.stop();
      this.gateNode.disconnect();
    }
    super.destroyAudio();
  }

  updateToMinimize(shouldMinimize){
    super.updateToMinimize(shouldMinimize);
    
    this.drawKeyboard(shouldMinimize);
    redrawConnectionLines();
  }
  
  serialize() {
    return {
       ...super.serialize(),
      isHold: this.isHold,
      midiOn: this.midiOn,
      rootOffset: this.rootOffset,
      lastNote: this.lastNote
    };
  }
}

class SequencerModule extends BaseModule {
  constructor(id, posX, posY, hue, sat, savedData = {}) {
    super(id, 'sequencer', posX, posY, hue, sat, savedData);
    
    this.tempo = savedData?.tempo !== undefined ? parseFloat(savedData.tempo) : 120;
    this.scale = savedData?.scale || 'major';
    this.gatet = savedData?.gatet !== undefined ? parseFloat(savedData.gatet) : .5;
    this.glide = savedData?.glide !== undefined ? parseFloat(savedData.glide) : 0;
    this.measuresPerSeq = savedData?.measuresPerSeq !== undefined ? parseInt(savedData.measuresPerSeq) : 4;
    this.beatsPerMeasure = savedData?.beatsPerMeasure !== undefined ? parseInt(savedData.beatsPerMeasure) : 4;    
    this.octaveStart = savedData?.octaveStart !== undefined ? parseInt(savedData.octaveStart) : 0;
    this.octaveEnd = savedData?.octaveEnd !== undefined ? parseInt(savedData.octaveEnd) : 1;
    this.gateValue = 0;
    this.tempoRangeArray = [0, 0.5, 1];
    this.tempoValueArray = [1, 120, 400];
    this.gatetRangeArray = [0, 1];
    this.gatetValueArray = [0, 1];
    this.glideRangeArray = [0, 1];
    this.glideValueArray = [0, 1];
    this.currentStep = -1;
    this.nextStepTime = 0;
    this.isRunning = false;
    this.updateFrame = null;    
    this.octaveOutputNodes = new Map();
    this.octaveGateNodes = new Map();    
    
    this.scales = [
      { value: 'major', label: 'Major', notes: [0, 2, 4, 5, 7, 9, 11, 12] },
      { value: 'minor', label: 'Minor', notes: [0, 2, 3, 5, 7, 8, 10, 12] },
      { value: 'major7th', label: 'Maj 7th', notes: [0, 4, 7, 11, 12, 16, 19, 23] },
      { value: 'minor7th', label: 'Min 7th', notes: [0, 3, 7, 10, 12, 15, 19, 22] },
      { value: 'majorPentatonic', label: 'Mj Pent', notes: [0, 4, 7, 12,] },
      { value: 'minorPentatonic', label: 'Mn Pent', notes: [0, 3, 7, 12] },
      { value: 'gate01', label: 'Gate 0/1', notes: [0, .01] },
      { value: 'level3', label: 'L 0-1 /2 ', notes: [0, .005, .01] },
      { value: 'level5', label: 'L 0-1 /4', notes: [0, .0025, .005, .0075, .01] },
      { value: 'level8', label: 'L 0-1 /10', notes: [0, .001, .002, .003, .004, .005, .006, .007, .008, .009, .01] }
    ];
    this.getScaleNotes();
    
    this.sequenceLength = this.measuresPerSeq * this.beatsPerMeasure;
    this.sequenceHeight = (this.octaveEnd - this.octaveStart) * this.notesOctLen + 1;
    
    this.grid = savedData?.grid ? savedData.grid
      : Array(this.sequenceHeight).fill().map(() => Array(this.sequenceLength).fill(0));
    this.activeNote = savedData?.activeNote || null;
    
    this.createUI();
    this.setupEventListeners();
  }

  createUI() {
    this.createModuleGui('Seq');

    this.addAudioInput();
    
    const controlsContainer = document.createElement('div');
    controlsContainer.className = 'rando-controls-container';
    this.div.appendChild(controlsContainer);
    
    this.playButton = document.createElement('button');
    this.playButton.style.width = '24px';    
    this.playButton.className = 'play-toggle';
    controlsContainer.appendChild(this.playButton);
      
    this.pScale = this.createSelect({
      id: 'scale',
      options: this.scales,
      selectedValue: this.scale,
      container: controlsContainer
    });    
    
    this.bpmInput = this.createText({
      id: `${this.id}:beatsPerMeasure`,
      value: this.beatsPerMeasure,
      width: '16px',
      container: controlsContainer,
    }).input;
    
    let label = document.createElement('span');
    label.style.width = '4px';
    label.style.marginLeft= '-4px';
    label.style.marginRight = '-3px';
    label.textContent = "x";
    controlsContainer.appendChild(label);
    
    this.sequenceLengthInput = this.createText({
      id: `${this.id}:measuresPerSeq`,
      value: this.measuresPerSeq,
      width: '16px',
      container: controlsContainer,
    }).input;
    
    label = document.createElement('span');
    label.style.width = '4px';
    label.style.marginLeft= '3px';
    label.style.marginRight = '-3px';
    label.textContent = "↑";
    controlsContainer.appendChild(label);
    
    this.octaveStartInput = this.createText({
      id: `${this.id}:octaveStart`,
      value: this.octaveStart,
      width: '16px',
      container: controlsContainer,
    }).input;
    
    label = document.createElement('span');
    label.style.width = '4px';
    label.style.marginRight = '-3px';
    label.textContent = "↓";
    controlsContainer.appendChild(label);
    
    this.octaveEndInput = this.createText({
      id: `${this.id}:octaveEnd`,
      value: this.octaveEnd,
      width: '16px',
      container: controlsContainer,
    }).input;

    this.div.appendChild(controlsContainer);

    this.pTempo = this.createSlider({
      id: `${this.id}:tempo`,
      rangeArray: this.tempoRangeArray,
      valueArray: this.tempoValueArray,
      value: this.tempo,
      unit: 'BPM',
      hasDropCircle: true,
      paramName: 'tempo'
    });

    this.pGatet = this.createSlider({
      id: `${this.id}:gatet`,
      rangeArray: this.gatetRangeArray,
      valueArray: this.gatetValueArray,
      value: this.gatet,
      unit: '%',
      hasDropCircle: true,
      paramName: 'gatet'
    });

    this.pGlide = this.createSlider({
      id: `${this.id}:glide`,
      rangeArray: this.glideRangeArray,
      valueArray: this.glideValueArray,
      value: this.glide,
      unit: '',
      hasDropCircle: true,
      paramName: 'glide'
    });
    
    // Create grid container and octave outputs container
    this.gridAndOutputsContainer = document.createElement('div');
    this.gridAndOutputsContainer.className = 'sequencer-grid-and-outputs';
    this.div.appendChild(this.gridAndOutputsContainer);

    this.rebuildGrid();
    
    this.setPlayPause( false, 'reset');

    this.createOutputCircles([
      { id: `${this.id}:frequency`, label: 'T' },
      { id: `${this.id}:gate`, label: 'G' }
    ]);        
  }
  
  initializeAudio(audioCtx) {
    this.detuneNode = audioCtx.createConstantSource();
    this.detuneNode.offset.value = this.activeNote || 0;
    this.detuneNode.start();
    this.gateNode = audioCtx.createConstantSource();
    this.gateNode.offset.value = 0;
    this.gateNode.start();    
    
    this.gateInputNode = audioCtx.createAnalyser();
    this.gateInputNode.fftSize = 32;  
    this.lastInputGate = 0;
    this.inputData = new Float32Array(32);

    // tempo/gatet/glide are not AudioParams, so read their modulated
    // parameterNodes output with analysers (like the gate input)
    this.tempoInputNode = audioCtx.createAnalyser();
    this.tempoInputNode.fftSize = 32;
    this.gatetInputNode = audioCtx.createAnalyser();
    this.gatetInputNode.fftSize = 32;
    this.glideInputNode = audioCtx.createAnalyser();
    this.glideInputNode.fftSize = 32;
    this.paramData = new Float32Array(32);
    this.effectiveTempo = this.tempo;
    this.effectiveGatet = this.gatet;
    this.effectiveGlide = this.glide;

    this.octaveOutputNodes.clear();
    this.octaveGateNodes.clear();
    const numOctaves = this.octaveEnd - this.octaveStart;
    for (let octave = 0; octave < numOctaves; octave++) {
      const freqNode = audioCtx.createConstantSource();
      freqNode.offset.value = 0;
      freqNode.start();
      this.octaveOutputNodes.set(octave, freqNode);
      
      const gateNode = audioCtx.createConstantSource();
      gateNode.offset.value = 0;
      gateNode.start();
      this.octaveGateNodes.set(octave, gateNode);
    }    

    this.inputs = [
      { id: `${this.id}:audio`, nodeOrParam: this.gateInputNode },
      { id: `${this.id}:tempo`, nodeOrParam: this.tempoInputNode },
      { id: `${this.id}:gatet`, nodeOrParam: this.gatetInputNode },
      { id: `${this.id}:glide`, nodeOrParam: this.glideInputNode }
    ];
    this.outputs = [
      { id: `${this.id}:frequency`, node: this.detuneNode },
      { id: `${this.id}:gate`, node: this.gateNode },
      ...Array.from({ length: numOctaves }, (_, i) => ({
        id: `${this.id}:octave${i}`,
        node: this.octaveOutputNodes.get(i)
      })),
      ...Array.from({ length: numOctaves }, (_, i) => ({
        id: `${this.id}:gate${i}`,
        node: this.octaveGateNodes.get(i)
      }))
    ];
    super.initializeAudio(audioCtx);
    
    this.updateFrame = requestAnimationFrame(() => this.updateSequence());
  }

  getScaleNotes() {
    const scaleObj = this.scales.find(scale => scale.value === this.scale);
    const intervals = scaleObj ? scaleObj.notes : this.scales[0].notes;
    
    this.notesOctLen = intervals.length-1;    
    const octaveNote = intervals[this.notesOctLen];
    
    this.notes=[];
    for (let octave = this.octaveStart; octave < this.octaveEnd; octave++) {
        //only add final ocatve on last one
        const currentIntervals = (octave === this.octaveEnd-1) ? intervals
          : intervals.slice(0, this.notesOctLen);

        currentIntervals.forEach(interval => {
            const cents = (octave * octaveNote + interval) * 100;
            this.notes.push(cents);
        });
    }

    // Reverse to match bottom up grid
    this.notes = this.notes.reverse();    
  }

  setPlayPause( state='toggle', reset=false) {
    
    this.isRunning = state=='toggle' ? !this.isRunning : state;
    
    //can stop but not start if no audio
    this.isRunning = this.isRunning && !!audioCtx && audioCtx.state == 'running';
    
    this.playButton.innerHTML = this.isRunning ? '<i class="material-icons">play_arrow</i>' : '<i class="material-icons">pause</i>';
    this.playButton.classList.toggle('active', this.isRunning);
    
    // reset sequencer to start from step 0
    if ( reset ) {
        this.currentStep = 0;
    }    
        
    if ( this.isRunning  ) {  //if starting
      // back a step to start from current step
      this.currentStep = (this.currentStep-1) % this.sequenceLength;
    }

    if (this.isRunning) {
      this.startSequence();
    } else {
      this.stopSequence();
    }
  }
  
  startSequence() {
    this.nextStepTime = audioCtx.currentTime;
    this.updateGridUI();
  }

  updateSequence() {
    this.updateFrame = requestAnimationFrame(() => this.updateSequence());
    
    if (!audioCtx) return;
    
    if (audioCtx.state !== 'running' && this.isRunning ) {
      this.setPlayPause(false);
      return;
    }
    
    //listen for input toggles (always)
    this.gateInputNode.getFloatTimeDomainData(this.inputData);      
    const inputGate = this.inputData[31] || 0;
    if (this.lastInputGate<.95 && inputGate >= 0.95 && !this.isRunning) {
      this.setPlayPause( true, 'reset');
    } else
    if (this.lastInputGate>.05 && inputGate <= 0.05 && this.isRunning) {
      this.setPlayPause( false);
    }
    this.lastInputGate = inputGate;

    this.updateEffectiveParams();

    //no more if not running
    if( !this.isRunning ){ return; }

    const currentTime = audioCtx.currentTime;
    const stepDuration = 60000 / this.effectiveTempo / this.beatsPerMeasure / 1000;

    // Advance step if current time exceeds next step time
    if (currentTime >= this.nextStepTime) {
      this.currentStep = (this.currentStep + 1) % this.sequenceLength;
      this.nextStepTime += stepDuration;
      this.updateGridUI();
    }

    this.updateOutputs();    
  }

  stopSequence() {
    // Do not reset startTime to preserve timing for pause/resume
    this.gateValue = 0;
    if (this.gateNode && audioCtx) {
      this.gateNode.offset.cancelScheduledValues( audioCtx.currentTime ); 
      this.gateNode.offset.linearRampToValueAtTime(0, audioCtx.currentTime+smallAudioTime );
    }
    this.octaveGateNodes.forEach(node => {
      node.offset.cancelScheduledValues(audioCtx.currentTime);
      node.offset.linearRampToValueAtTime(0, audioCtx.currentTime + smallAudioTime);
    });
    this.updateGridUI();
  }

  updateOutputs() {
    if (!this.detuneNode || !this.gateNode || !audioCtx) return;
    let activeNote = null;
    let gateOn = this.isRunning;
    let isTieNote = false;
    
    const octaveActiveNotes = new Map();
    const octaveGates = new Map();

    if (this.isRunning) {
      // Find active regular or tie note in current step
      for (let row = 0; row < this.sequenceHeight; row++) {
        if (this.grid[row][this.currentStep] === 1 || this.grid[row][this.currentStep] === 2) {
          gateOn = true;
          if (activeNote === null || row < activeNote.row) {
            activeNote = { row, cents: this.notes[row] };
            isTieNote = this.grid[row][this.currentStep] === 2;
          }          
          // top row is the octave note of the highest octave, clamp it into that octave
          const octaveIndex = Math.min(
            Math.floor((this.sequenceHeight - 1 - row) / this.notesOctLen),
            this.octaveEnd - this.octaveStart - 1
          );
          if (!octaveActiveNotes.has(octaveIndex) || row < octaveActiveNotes.get(octaveIndex).row) {
            octaveActiveNotes.set(octaveIndex, { row, cents: this.notes[row] });
            octaveGates.set(octaveIndex, true);
          }
        }
      }
    }

    const currentTime = audioCtx.currentTime;
    const stepDuration = 60000 / this.effectiveTempo / this.beatsPerMeasure / 1000;
    const gatePercentage = this.effectiveGatet;
    const gateDuration = gatePercentage * stepDuration;

    // Calculate the start time of the current step
    const currentStepStartTime = this.nextStepTime - stepDuration;
    const timeSinceStep = currentTime - currentStepStartTime;

    // Check if any tie note exists in the next step to sustain the gate
    let isSustainedByTie = false;
    if (activeNote) {
      let nextStep = (this.currentStep + 1) % this.sequenceLength;
      if (this.grid.some(row => row[nextStep] === 2)) {
        isSustainedByTie = true;
      }
    }

    // Gate is active if there's a note and either sustained by tie or within gate duration
    const isGateActive = gateOn && activeNote && (
      isSustainedByTie ||
      gatePercentage >= 1 ||
      timeSinceStep <= gateDuration
    );
    
    // Toggle note-on class on playButton
    this.playButton.classList.toggle('note-on', isGateActive);

    if (activeNote) {
      const targetCents = activeNote.cents;
      if (isTieNote && this.effectiveGlide > 0 && this.activeNote !== null) {
        const glideDuration = gateDuration * this.effectiveGlide;
        const startCents = this.activeNote;
        const centsDiff = targetCents - startCents;
        const glideStartTime = currentStepStartTime;
        const glideEndTime = glideStartTime + glideDuration;
        const elapsed = currentTime - glideStartTime;
        let t = Math.min(elapsed / glideDuration, 1); // Progress from 0 to 1
        t = 1 - (1 - t)**1.5; // curve it a little

        // Linear interpolation for current cents
        const currentCents = startCents + t * centsDiff;
        this.detuneNode.offset.setValueAtTime(currentCents, currentTime);
        this.activeNote = currentCents;
      } else {
        // No glide for normal notes or if glide is 0
        this.detuneNode.offset.setValueAtTime(targetCents, currentTime);
        this.activeNote = targetCents;
      }
    } else {
      this.activeNote = null;
    }

    this.gateValue = isGateActive ? 1 : 0;
    this.gateNode.offset.setTargetAtTime(this.gateValue, currentTime, smallAudioTime);
    
    // Update octave output and gate nodes
    this.octaveOutputNodes.forEach((detuneNode, octaveIndex) => {
      const activeOctaveNote = octaveActiveNotes.get(octaveIndex);
      if (activeOctaveNote && isGateActive) {
        detuneNode.offset.setValueAtTime(activeOctaveNote.cents, currentTime);
      }
    });
    
    this.octaveGateNodes.forEach((gateNode, octaveIndex) => {
      const gateActive = octaveGates.get(octaveIndex) && isGateActive;
      gateNode.offset.setTargetAtTime(gateActive ? 1 : 0, currentTime, smallAudioTime);
    });
  }

  updateGridUI() {
    this.gridElements.forEach((row, rowIdx) => {
      row.forEach((square, colIdx) => {
        square.classList.toggle('current', colIdx === this.currentStep);
        square.classList.toggle('note', this.grid[rowIdx][colIdx] === 1);
        square.classList.toggle('tie', this.grid[rowIdx][colIdx] === 2);
      });
    });
  }

  readParamInput(analyserNode, fallback) {
    if (!analyserNode) {  return fallback;  }
    analyserNode.getFloatTimeDomainData(this.paramData);
    const value = this.paramData[31];
    return Number.isFinite(value) ? value : fallback;
  }

  // effective tempo/gatet/glide = (slider value + sum inputs) * mod inputs
  updateEffectiveParams() {
    if (!this.tempoInputNode) {  return;  }
    const tempo = Math.max(1, this.readParamInput(this.tempoInputNode, this.tempo));
    this.effectiveGatet = Math.max(0, this.readParamInput(this.gatetInputNode, this.gatet));
    this.effectiveGlide = Math.max(0, this.readParamInput(this.glideInputNode, this.glide));
    if (tempo !== this.effectiveTempo) {
      this.updatePerTempo(this.effectiveTempo, tempo);
      this.effectiveTempo = tempo;
    }
  }

  updatePerTempo(oldTempo = this.effectiveTempo, newTempo = this.tempo){
    if (!this.isRunning || !audioCtx || !oldTempo) {  return;  }

    const currentTime = audioCtx.currentTime;
    const oldStepDuration = 60000 / oldTempo / this.beatsPerMeasure / 1000;    
    
    const timeInStep = currentTime - (this.nextStepTime - oldStepDuration);
    const fractionalStep = timeInStep / oldStepDuration;

    const newStepDuration = 60000 / newTempo / this.beatsPerMeasure / 1000;

    this.nextStepTime = currentTime + (1 - fractionalStep) * newStepDuration;
  }
  
  setupEventListeners() {
    super.setupEventListeners();         

    this.div.querySelector('.sequencer-grid').addEventListener('contextmenu', e => e.preventDefault());

    this.playButton.addEventListener('click', () => {
      this.setPlayPause('toggle');
    });
    
    this.pScale.select.addEventListener('change', () => {
      this.updateParameter('scale', this.pScale.select.value, () => {
        this.rebuildGrid(); 
        if (this.isRunning) this.updateOutputs();        
      });
    });
    
    this.setupTextListener(
      this.bpmInput,
      'beatsPerMeasure',
      (value) => {
        return clamp( value, 1, 16 );
      },
      () => this.rebuildGrid()
    );

    this.setupTextListener(
      this.sequenceLengthInput,
      'measuresPerSeq',
      (value) => {
        return clamp( value, 1, 16 );
      },
      () => this.rebuildGrid()
    );  
    
    this.setupTextListener(
      this.octaveStartInput,
      'octaveStart',
      (value) => {
        this.oldStart = this.octaveStart;
        return clamp( value, -5, this.octaveEnd - 1 );
      },
      () => this.rebuildGrid(this.oldStart)
    );

    this.setupTextListener(
      this.octaveEndInput,
      'octaveEnd',
      (value) => {
        return clamp( value, this.octaveStart+1, 10 );
      },
      () => this.rebuildGrid()
    );

    this.documentListeners = this.documentListeners || [];
    this.onDocKeyDown = (e) => {
      if (e.repeat) return;
      // don't hijack keys while typing in an input/textarea
      if (isTypingTarget(e.target)) return;
      if (e.code === 'Space') {        
        e.preventDefault();        
        const newState = e.shiftKey ? false : 'toggle';
        const doReset = e.shiftKey ? true : false;        
        if (!audioCtx) {
          setTimeout(() => {
            this.setPlayPause(newState, doReset);
          }, 1);
        } else {
          this.setPlayPause(newState, doReset);
        }
      } else if (e.code === 'ArrowLeft') {        
        e.preventDefault();
        const doReset = true;
        this.setPlayPause(this.isRunning, doReset);
        this.updateGridUI();
        this.updateOutputs();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();      
        const stepDuration = 60000 / this.tempo / this.beatsPerMeasure / 1000;
        this.currentStep = (this.currentStep + 1) % this.sequenceLength;
        const stepsSinceStart = this.currentStep;
        const sequenceStartTime = this.nextStepTime - (stepDuration * (this.currentStep + 1));
      this.nextStepTime = sequenceStartTime + (stepsSinceStart * stepDuration);
        this.updateGridUI();
        this.updateOutputs();
      }
    };
    document.addEventListener('keydown', this.onDocKeyDown);
    this.documentListeners.push(['keydown', this.onDocKeyDown]);

    this.setupSliderListener(
      this.pTempo.slider,
      this.pTempo.valueInput,
      'tempo',
      'BPM',
      () => {},
      this.tempoRangeArray,
      this.tempoValueArray
    );

    this.setupSliderListener(
      this.pGatet.slider,
      this.pGatet.valueInput,
      'gatet',
      '%',
      () => this.updateOutputs(),
      this.gatetRangeArray,
      this.gatetValueArray
    );

    this.setupSliderListener(
      this.pGlide.slider,
      this.pGlide.valueInput,
      'glide',
      '',
      () => this.updateOutputs(),
      this.glideRangeArray,
      this.glideValueArray
    );
    
    this.setupGridListeners();
  }
  
  setupGridListeners() {
    this.gridDrawingType = null;

    this.gridElements.forEach((row, rowIdx) => {
      row.forEach((square, colIdx) => {
        square.addEventListener('mousedown', e => {
          e.preventDefault();
          if (e.button === 0) {
            if (e.shiftKey) {
              this.gridDrawingType = 2; // Tie note
            } else {
              this.gridDrawingType = 1; // Regular note
            }
          } else if (e.button === 2) {
            this.gridDrawingType = 0;
          }
          this.updateGridSquare( square, rowIdx, colIdx, this.gridDrawingType );
        });

        square.addEventListener('mouseenter', () => {
          if (this.gridDrawingType!==null) {
            this.updateGridSquare( square, rowIdx, colIdx, this.gridDrawingType );
          }
        });
      });
    });
    
    this.updateGridSquare = function(square, rowIdx, colIdx, noteType){
      this.grid[rowIdx][colIdx] = noteType;
      if( noteType == 1 ){
        square.classList.add('active');                
      }else{
        square.classList.remove('active');
      }
      if (colIdx === this.currentStep) this.updateOutputs();
      saveSettings();
      this.updateGridUI();
    }

    // register the document mouseup once (grid is rebuilt often)
    if (!this.onDocMouseUp) {
      this.documentListeners = this.documentListeners || [];
      this.onDocMouseUp = () => {
        this.gridDrawingType = null;
      };
      document.addEventListener('mouseup', this.onDocMouseUp);
      this.documentListeners.push(['mouseup', this.onDocMouseUp]);
    }
  }      
  
  rebuildGrid( oldOctaveStart = this.octaveStart ) {
    
    this.getScaleNotes();
        
    const oldLength = this.sequenceLength;
    const newLength = this.sequenceLength = this.measuresPerSeq * this.beatsPerMeasure;            

    const oldHeight = this.sequenceHeight;
    this.sequenceHeight = (this.octaveEnd - this.octaveStart) * this.notesOctLen + 1;
    
    // Calculate the shift in terms of rows, considering bottom-to-top octaves
    const octaveStartDiff = (this.octaveStart - oldOctaveStart) * this.notesOctLen;
    // Adjust shift based on the difference in grid heights (from bottom)
    const heightDiff = this.sequenceHeight - oldHeight;
    const rowShift = octaveStartDiff + heightDiff;

    // Create a new grid with the correct dimensions
    this.grid = Array(this.sequenceHeight).fill().map((_, rowIdx) => {
      // Map new row index to old row index, from bottom-up perspective
      const oldRowIdx = rowIdx - rowShift;

      // If the old row index is valid (within old grid bounds), copy and adjust length
      if (oldRowIdx >= 0 && oldRowIdx < oldHeight) {
        const oldRow = this.grid[oldRowIdx];
        if (newLength > oldLength) {
          return [...oldRow.slice(0, oldLength), ...Array(newLength - oldLength).fill(0)];
        } else {
          return oldRow.slice(0, newLength);
        }
      }
      // For rows that don't map to the old grid (new or shifted out), create empty row
      return Array(newLength).fill(0);
    });

    if (this.currentStep >= newLength) {
      this.currentStep = -1;
      this.nextStepTime = audioCtx?.currentTime;
    }    
    
    this.createGrid(this.isMinimized);
    this.div.querySelector('.sequencer-grid').classList.toggle('minimized', this.isMinimized);
    this.setupGridListeners();
    this.syncOctaveOutputs();
    this.updateOutputs();
    redrawConnectionLines();
    saveSettings();
  }

  // keep per-octave output nodes and this.outputs in sync with the octave range
  syncOctaveOutputs() {
    if (!audioCtx || !this.detuneNode) {  return;  }
    const numOctaves = this.octaveEnd - this.octaveStart;

    [this.octaveOutputNodes, this.octaveGateNodes].forEach(nodeMap => {
      nodeMap.forEach((node, octave) => {
        if (octave >= numOctaves) {
          node.stop();
          node.disconnect();
          nodeMap.delete(octave);
        }
      });
      for (let octave = 0; octave < numOctaves; octave++) {
        if (!nodeMap.has(octave)) {
          const node = audioCtx.createConstantSource();
          node.offset.value = 0;
          node.start();
          nodeMap.set(octave, node);
        }
      }
    });

    this.outputs = [
      { id: `${this.id}:frequency`, node: this.detuneNode },
      { id: `${this.id}:gate`, node: this.gateNode },
      ...Array.from({ length: numOctaves }, (_, i) => ({
        id: `${this.id}:octave${i}`,
        node: this.octaveOutputNodes.get(i)
      })),
      ...Array.from({ length: numOctaves }, (_, i) => ({
        id: `${this.id}:gate${i}`,
        node: this.octaveGateNodes.get(i)
      }))
    ];

    // drop connections from octave outputs that no longer exist
    const validOutputs = new Set(this.outputs.map(output => output.id));
    for (const sourceId of Array.from(connections.keys())) {
      const [sourceModuleId, outputName] = sourceId.split(':');
      if (parseInt(sourceModuleId) === this.id && /^(octave|gate)\d+$/.test(outputName) && !validOutputs.has(sourceId)) {
        connections.delete(sourceId);
      }
    }

    modules.forEach(module => updateModule(module));
  }

  createGrid(minimized = false) {
    let gridContainer = this.div.querySelector('.sequencer-grid');
    if (!gridContainer) {
      gridContainer = document.createElement('div');
      gridContainer.className = 'sequencer-grid';
      this.gridAndOutputsContainer.appendChild(gridContainer);
    }
    const gridSquareHeight = minimized ? 6 : 17;
    gridContainer.style.gridTemplateColumns = `repeat(${this.sequenceLength}, ${gridSquareHeight}px)`;
    gridContainer.style.gridTemplateRows = `repeat(${this.sequenceHeight}, ${gridSquareHeight}px)`;
    gridContainer.innerHTML = '';
    
    let measureset = this.sequenceLength; // Default fallback
    const preferredOrder = [4, 3, 5, 2, 6, 1, 7, 8, 9, 10];

    for (const divisor of preferredOrder) {
      if (this.measuresPerSeq % divisor === 0) {
        measureset = divisor * this.beatsPerMeasure;
        break;
      }
    }
    
    this.gridElements = [];
    for (let row = 0; row < this.sequenceHeight; row++) {
      const rowElements = [];
      const isOctaveRow = row % this.notesOctLen === 0;
      for (let col = 0; col < this.sequenceLength; col++) {
        const square = document.createElement('div');
        square.className = 'sequencer-square';
        square.dataset.row = row;
        square.dataset.col = col;
        if (isOctaveRow) {
          square.style.backgroundColor = col == 0 ? '#444433' : '#333322';
        } // Octave bg
        if (col % this.beatsPerMeasure === 0) {
          square.style.borderColor = '#666e44';
        } // Beat border
        if (col % measureset === 0) {
          square.style.borderColor = '#88774b';
        } // Measure border 
        square.classList.toggle('note', this.grid[row][col] === 1);
        square.classList.toggle('tie', this.grid[row][col] === 2);
        gridContainer.appendChild(square);
        rowElements.push(square);
      }
      this.gridElements.push(rowElements);
    }

    // Create octave outputs container
    let octaveOutputsContainer = this.div.querySelector('.sequencer-octave-outputs');
    if (!octaveOutputsContainer) {
      octaveOutputsContainer = document.createElement('div');
      octaveOutputsContainer.className = 'sequencer-octave-outputs';      
      this.gridAndOutputsContainer.appendChild(octaveOutputsContainer);
    }
    octaveOutputsContainer.innerHTML = '';
    const octaveRowHeight = `calc(${this.notesOctLen * (gridSquareHeight)}px)`;
    octaveOutputsContainer.style.gridTemplateRows = `repeat(${this.octaveEnd - this.octaveStart}, ${octaveRowHeight})`;
    octaveOutputsContainer.style.gridTemplateColumns = 'auto auto'; // Two columns for T and G
    octaveOutputsContainer.style.marginTop = `${gridSquareHeight}px`;

    // Add drag circles for each octave (frequency and gate)
    const numOctaves = this.octaveEnd - this.octaveStart;
    for (let octave = 0; octave < numOctaves; octave++) {
      const freqDragCircle = this.createOutputCircle({
        id: `${this.id}:octave${octave}`,
        label: 'T',
        container: octaveOutputsContainer,
        index: 0
      });
      freqDragCircle.style.gridRow = `${numOctaves - octave} / span 1`;
      freqDragCircle.style.gridColumn = '1 / 2';
      this[`octave${octave}Drag`] = freqDragCircle;

      const gateDragCircle = this.createOutputCircle({
        id: `${this.id}:gate${octave}`,
        label: 'G',
        container: octaveOutputsContainer,
        index: 1
      });
      gateDragCircle.style.gridRow = `${numOctaves - octave} / span 1`;
      gateDragCircle.style.gridColumn = '2 / 3';
      this[`gate${octave}Drag`] = gateDragCircle;
    }
    
    this.setupConnectionListeners();
  }  

  updateToMinimize(shouldMinimize){
    super.updateToMinimize(shouldMinimize);
    this.div.querySelector('.sequencer-grid').classList.toggle('minimized', shouldMinimize);
    
    this.createGrid(shouldMinimize);
    this.setupGridListeners();
    this.updateOutputs();
    redrawConnectionLines();
  }
  
  destroyAudio() {
    if (this.detuneNode) {
      this.detuneNode.stop();
      this.detuneNode.disconnect();
    }
    if (this.gateNode) {
      this.gateNode.stop();
      this.gateNode.disconnect();
    }
    this.octaveOutputNodes.forEach(node => {
      node.stop();
      node.disconnect();
    });
    this.octaveOutputNodes.clear();
    this.octaveGateNodes.forEach(node => {
      node.stop();
      node.disconnect();
    });
    this.octaveGateNodes.clear();
    if (this.gateInputNode) this.gateInputNode.disconnect();
    if (this.tempoInputNode) this.tempoInputNode.disconnect();
    if (this.gatetInputNode) this.gatetInputNode.disconnect();
    if (this.glideInputNode) this.glideInputNode.disconnect();
    if (this.updateFrame) {
      cancelAnimationFrame(this.updateFrame);
      this.updateFrame = null;
    }
    super.destroyAudio();
  }

  serialize() {
    return {
      ...super.serialize(),
      tempo: this.tempo,
      scale: this.scale,
      gatet: this.gatet,
      glide: this.glide,
      grid: this.grid,
      measuresPerSeq: this.measuresPerSeq,
      beatsPerMeasure: this.beatsPerMeasure,
      octaveStart: this.octaveStart,
      octaveEnd: this.octaveEnd
    };
  }
}

class ADSRModule extends BaseModule {
  constructor(id, posX, posY, hue, sat, savedData = {}) {
    super(id, 'adsr', posX, posY, hue, sat, savedData);
    this.attack = savedData?.attack !== undefined ? parseFloat(savedData.attack) : 0.1;
    this.decay = savedData?.decay !== undefined ? parseFloat(savedData.decay) : 0.2;
    this.sustain = savedData?.sustain !== undefined ? parseFloat(savedData.sustain) : 0.7;
    this.release = savedData?.release !== undefined ? parseFloat(savedData.release) : 0.3;
    this.attackRangeArray = [0, 0.5, 1];
    this.attackValueArray = [0, 1, 2];
    this.decayRangeArray = [0, 0.5, 1];
    this.decayValueArray = [0, 0.5, 1];
    this.sustainRangeArray = [0, 1];
    this.sustainValueArray = [0, 1];
    this.releaseRangeArray = [0, 0.5, 1];
    this.releaseValueArray = [0, 0.3, 10];    
    
    this.graphWidthNrm = 264;
    this.graphWidthMin = 190;
    this.graphHeightNrm = 100;
    this.graphHeightMin = 65;
    
    this.createUI();
    this.setupEventListeners();
  }

  createUI() {
    this.createModuleGui('ADSR');

    this.addAudioInput();

    // Create first row: ATT and DEC
    const row1 = document.createElement('div');
    row1.className = 'adsr-slider-row';

    this.pAttack = this.createSlider({
      id: `${this.id}:attack`,
      rangeArray: this.attackRangeArray,
      valueArray: this.attackValueArray,
      value: this.attack,
      unit: 's',
      hasDropCircle: true,
      paramName: 'att'
    });
    row1.appendChild(this.pAttack.container);

    this.pDecay = this.createSlider({
      id: `${this.id}:decay`,
      rangeArray: this.decayRangeArray,
      valueArray: this.decayValueArray,
      value: this.decay,
      unit: 's',
      hasDropCircle: true,
      paramName: 'dec'
    });
    row1.appendChild(this.pDecay.container);

    this.div.appendChild(row1);

    // Create second row: SUST and REL
    const row2 = document.createElement('div');
    row2.className = 'adsr-slider-row';

    this.pSustain = this.createSlider({
      id: `${this.id}:sustain`,
      rangeArray: this.sustainRangeArray,
      valueArray: this.sustainValueArray,
      value: this.sustain,
      unit: '',
      hasDropCircle: true,
      paramName: 'sus'
    });
    row2.appendChild(this.pSustain.container);

    this.pRelease = this.createSlider({
      id: `${this.id}:release`,
      rangeArray: this.releaseRangeArray,
      valueArray: this.releaseValueArray,
      value: this.release,
      unit: 's',
      hasDropCircle: true,
      paramName: 'rel'
    });
    row2.appendChild(this.pRelease.container);

    this.div.appendChild(row2);

    const svgContainer = document.createElement('div');
    svgContainer.className = 'envelope-svg';
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('width', this.isMinimized ? this.graphWidthMin : this.graphWidthNrm );
    this.svg.setAttribute('height', this.isMinimized ? this.graphHeightMin : this.graphHeightNrm);
    svgContainer.appendChild(this.svg);
    this.div.appendChild(svgContainer);    

    this.createOutputCircles([{ id: `${this.id}:level`, label: 'E' }]);

    this.setupControlPoints();
    this.updateEnvGraph();
  }

  ADSRNode = class extends AudioWorkletNode {
    constructor(context) {
      super(context, 'adsrProcessor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        parameterData: {
          attack: 0.1,
          decay: 0.2,
          sustain: 0.7,
          release: 0.3
        }
      });
    }
  }

  initializeAudio(audioCtx) {
    this.node = new this.ADSRNode(audioCtx);
    var attack = this.node.parameters.get('attack')
    // base values come from the parameterNodes constant sources (sum/mod inputs)
    this.node.parameters.get('attack').value = 0;
    this.node.parameters.get('decay').value = 0;
    this.node.parameters.get('sustain').value = 0;
    this.node.parameters.get('release').value = 0;

    this.inputs = [
      { id: `${this.id}:audio`, nodeOrParam: this.node },
      { id: `${this.id}:attack`, nodeOrParam: this.node.parameters.get('attack') },
      { id: `${this.id}:decay`, nodeOrParam: this.node.parameters.get('decay') },
      { id: `${this.id}:sustain`, nodeOrParam: this.node.parameters.get('sustain') },
      { id: `${this.id}:release`, nodeOrParam: this.node.parameters.get('release') }
    ];
    this.outputs = [
      { id: `${this.id}:level`, node: this.node }
    ];
    super.initializeAudio(audioCtx);
  }

  setupControlPoints() {
    this.controlPoints = [];

    const createControlPoint = (type) => {
      const point = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      point.setAttribute('r', '2');
      point.setAttribute('fill', `hsla(${this.hue}, 50%, 60%)`);
      point.setAttribute('stroke', `hsla(${this.hue}, 50%, 80%)`);
      point.setAttribute('stroke-width', '1');
      point.classList.add('control-point');
      point.style.cursor = 'pointer';
      //point.style.visibility = 'hidden';
      this.svg.appendChild(point);
      this.controlPoints.push({ element: point, type });
      return point;
    };

    // Create control points
    ['attack', 'decay', 'release'].forEach(type => {
      createControlPoint(type);
    });

    // Show/hide control points on hover
    this.svg.addEventListener('mouseenter', () => {
      this.controlPoints.forEach(point => {
        point.element.setAttribute('r', '5');
      });
    });
    this.svg.addEventListener('mouseleave', () => {
      this.controlPoints.forEach(point => {
        if( draggedPoint==null ){
          point.element.setAttribute('r', '2');
        }
      });
    });

    // Dragging logic
    let draggedPoint = null;

    this.controlPoints.forEach(point => {
      point.element.addEventListener('mousedown', (e) => {
        e.preventDefault();
        draggedPoint = point;
      });
    });

    this.documentListeners = this.documentListeners || [];
    this.onDocMouseMove = (e) => {
      if (!draggedPoint) return;
      e.preventDefault();
      const rect = this.svg.getBoundingClientRect();
      let x = e.clientX - rect.left;
      let y = e.clientY - rect.top;
      const width = this.isMinimized ? this.graphWidthMin : this.graphWidthNrm;
      const height = this.isMinimized ? this.graphHeightMin : this.graphHeightNrm;
      const totalTime = this.attack + this.decay + this.release + 1;
      const xScale = width / totalTime;
      
      x = clamp(x, 0, width);
      y = clamp(y, 0, height);

      this.updateParameterFromDrag(draggedPoint.type, x, y);
    };
    document.addEventListener('mousemove', this.onDocMouseMove);
    this.documentListeners.push(['mousemove', this.onDocMouseMove]);

    this.onDocMouseUp = (e) => {
      if (draggedPoint) {
        const rect = this.svg.getBoundingClientRect();
        const isOutside = e.clientX < rect.left || e.clientX > rect.right || 
                         e.clientY < rect.top || e.clientY > rect.bottom;
        
        if (isOutside) {
          this.controlPoints.forEach(point => {
            point.element.setAttribute('r', '2');
          });
        }
      }
      draggedPoint = null;      
    };
    document.addEventListener('mouseup', this.onDocMouseUp);
    this.documentListeners.push(['mouseup', this.onDocMouseUp]);
  }
  
  updateEnvGraph() {
    const attack = this.attack;
    const decay = this.decay;
    const sustain = this.sustain;
    const release = this.release;
    const totalTime = attack + decay + release + 1; // +1 for sustain phase
    const width = this.isMinimized ? this.graphWidthMin : this.graphWidthNrm;
    const height = this.isMinimized ? this.graphHeightMin : this.graphHeightNrm;
    const xScale = width / totalTime;
    const yScale = height;

    // Clear SVG
    this.svg.innerHTML = '';

    // Background
    const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bgRect.setAttribute('x', '0');
    bgRect.setAttribute('y', '0');
    bgRect.setAttribute('width', width);
    bgRect.setAttribute('height', height);
    bgRect.setAttribute('fill', '#000000');
    this.svg.appendChild(bgRect);

    // Filled envelope
    const fillPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const fillD = [
      `M 0 ${height}`,
      `L ${attack * xScale} 0`,
      `L ${(attack + decay) * xScale} ${height - sustain * yScale}`,
      `L ${(attack + decay + 1) * xScale} ${height - sustain * yScale}`,
      `L ${(attack + decay + 1 + release) * xScale} ${height}`,
      `L ${width} ${height}`,
      `L 0 ${height}`
    ].join(' ');
    fillPath.setAttribute('d', fillD);
    fillPath.setAttribute('fill', `hsla(${this.hue}, 50%, 20%)`);
    this.svg.appendChild(fillPath);

    // Outline
    const outlinePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const outlineD = [
      `M 0 ${height}`,
      `L ${attack * xScale} 0`,
      `L ${(attack + decay) * xScale} ${height - sustain * yScale}`,
      `L ${(attack + decay + 1) * xScale} ${height - sustain * yScale}`,
      `L ${(attack + decay + 1 + release) * xScale} ${height}`
    ].join(' ');
    outlinePath.setAttribute('d', outlineD);
    outlinePath.setAttribute('stroke', `hsl(${this.hue}, 50%, 70%)`);
    outlinePath.setAttribute('stroke-width', '2');
    outlinePath.setAttribute('fill', 'none');
    this.svg.appendChild(outlinePath);
    
    this.controlPoints.forEach(point => {
      this.svg.appendChild(point.element);
      if (point.type === 'attack') {
        point.element.setAttribute('cx', attack * xScale);
        point.element.setAttribute('cy', 0);
      } else if (point.type === 'decay') {
        point.element.setAttribute('cx', (attack + decay) * xScale);
        point.element.setAttribute('cy', height - sustain * yScale);
      } else if (point.type === 'release') {
        point.element.setAttribute('cx', (attack + decay + 1) * xScale);
        point.element.setAttribute('cy', height - sustain * yScale);
      }
    });
  }

  updateParameterFromDrag(type, x, y) {
    const width = this.isMinimized ? this.graphWidthMin : this.graphWidthNrm;
    const height = this.isMinimized ? this.graphHeightMin : this.graphHeightNrm;
    const totalTime = this.attack + this.decay + this.release + 1;
    const xScale = width / totalTime;

    if (type === 'attack') {
      const newAttack = clamp(x / xScale, this.attackValueArray[0], this.attackValueArray[2]);
      this.updateParameter('attack', newAttack, () => {
        this.pAttack.slider.value = this.valueToSlider(newAttack, this.attackRangeArray, this.attackValueArray);
        this.pAttack.valueInput.value = newAttack.toFixed(2);
        this.updateEnvGraph();
      });
    } else if (type === 'decay') {
      const newDecay = clamp(x / xScale - this.attack, this.decayValueArray[0], this.decayValueArray[2]);
      const newSustain = clamp(1 - y / height, this.sustainValueArray[0], this.sustainValueArray[1]);
      this.updateParameter('decay', newDecay, () => {
        this.pDecay.slider.value = this.valueToSlider(newDecay, this.decayRangeArray, this.decayValueArray);
        this.pDecay.valueInput.value = newDecay.toFixed(2);
        this.updateEnvGraph();
      });
      this.updateParameter('sustain', newSustain, () => {
        this.pSustain.slider.value = this.valueToSlider(newSustain, this.sustainRangeArray, this.sustainValueArray);
        this.pSustain.valueInput.value = newSustain.toFixed(2);
        this.updateEnvGraph();
      });
    } else if (type === 'release') {
      // Calculate new release such that
      //   (attack + decay + 1) scales to x,
      //   (attack + decay + 1 + newRelease) = width
      const noReleaseDuration = this.attack + this.decay + 1;
      const noReleaseXScale = x / noReleaseDuration;
      const newRelease = clamp((width - x) / noReleaseXScale, this.releaseValueArray[0], this.releaseValueArray[2]);
      const newSustain = clamp(1 - y / height, this.sustainValueArray[0], this.sustainValueArray[1]);
      
      this.updateParameter('release', newRelease, () => {
        this.pRelease.slider.value = this.valueToSlider(newRelease, this.releaseRangeArray, this.releaseValueArray);
        this.pRelease.valueInput.value = newRelease.toFixed(2);
        this.updateEnvGraph();
      });
      this.updateParameter('sustain', newSustain, () => {
        this.pSustain.slider.value = this.valueToSlider(newSustain, this.sustainRangeArray, this.sustainValueArray);
        this.pSustain.valueInput.value = newSustain.toFixed(2);
        this.updateEnvGraph();
      });
    }
  }
    
  setupEventListeners() {
    super.setupEventListeners();

    this.setupSliderListener(
      this.pAttack.slider,
      this.pAttack.valueInput,
      'attack',
      's',
      () => this.updateEnvGraph(),
      this.attackRangeArray,
      this.attackValueArray
    );

    this.setupSliderListener(
      this.pDecay.slider,
      this.pDecay.valueInput,
      'decay',
      's',
      () => this.updateEnvGraph(),
      this.decayRangeArray,
      this.decayValueArray
    );

    this.setupSliderListener(
      this.pSustain.slider,
      this.pSustain.valueInput,
      'sustain',
      '',
      () => this.updateEnvGraph(),
      this.sustainRangeArray,
      this.sustainValueArray
    );

    this.setupSliderListener(
      this.pRelease.slider,
      this.pRelease.valueInput,
      'release',
      's',
      () => this.updateEnvGraph(),
      this.releaseRangeArray,
      this.releaseValueArray
    );
  }

  destroyAudio() {
    if (this.node) {
      this.node.disconnect();
    }
    super.destroyAudio();
  }

  updateToMinimize(shouldMinimize){
    this.svg.setAttribute('width', shouldMinimize ? this.graphWidthMin : this.graphWidthNrm );
    this.svg.setAttribute('height', shouldMinimize ? this.graphHeightMin : this.graphHeightNrm);
    this.updateEnvGraph();
    super.updateToMinimize(shouldMinimize);
  }
  
  serialize() {
    return {
      ...super.serialize(),
      attack: this.attack,
      decay: this.decay,
      sustain: this.sustain,
      release: this.release
    };
  }
}

class RouterModule extends BaseModule {
  constructor(id, posX, posY, hue, sat, savedData = {}) {
    super(id, 'router', posX, posY, hue, sat, savedData);
    this.numInputs = savedData?.numInputs !== undefined ? clamp(parseInt(savedData.numInputs) || 1, 1, 16) : 2;
    this.numOutputs = savedData?.numOutputs !== undefined ? clamp(parseInt(savedData.numOutputs) || 1, 1, 16) : 2;
    this.inputMode = savedData?.inputMode || 'AND';
    this.outputMode = savedData?.outputMode || 'AND';
    this.inputStates = savedData?.inputStates || Array(this.numInputs).fill(false);
    this.outputStates = savedData?.outputStates || Array(this.numOutputs).fill(false);
    this.inputButtons = [];
    this.outputButtons = [];
    this.inputNodes = [];
    this.outputNodes = [];
    this.createUI();
    this.setupEventListeners();
  }

  createUI() {
    this.createModuleGui('Rout');
    this.div.classList.add('router-module');

    const controlsContainer = document.createElement('div');
    controlsContainer.className = 'router-controls-container';
    this.div.appendChild(controlsContainer);

    // Input Setup Row
    const inputSetupRow = document.createElement('div');
    inputSetupRow.className = 'router-setup-row';
    this.inputAudioContainer = document.createElement('div');
    this.inputAudioContainer.className = 'audio-input-container';
    inputSetupRow.appendChild(this.inputAudioContainer);
    this.addAudioInput({ id: `${this.id}:inputSelect_audio`, container: this.inputAudioContainer });
    this.inputNumInput = this.createText({
      id: `${this.id}:numInputs:audio`,
      value: this.numInputs,
      width: '16px',
      paramName: 'IN',
      container: inputSetupRow
    }).input;
    this.inputModeButton = document.createElement('button');
    this.inputModeButton.className = 'router-mode-toggle';
    this.inputModeButton.textContent = this.inputMode;
    inputSetupRow.appendChild(this.inputModeButton);
    controlsContainer.appendChild(inputSetupRow);

    // Output Setup Row
    const outputSetupRow = document.createElement('div');
    outputSetupRow.className = 'router-setup-row';
    this.outputAudioContainer = document.createElement('div');
    this.outputAudioContainer.className = 'audio-input-container';
    outputSetupRow.appendChild(this.outputAudioContainer);
    this.addAudioInput({ id: `${this.id}:outputSelect_audio`, container: this.outputAudioContainer });
    this.outputNumInput = this.createText({
      id: `${this.id}:numOutputs:audio`,
      value: this.numOutputs,
      width: '16px',
      paramName: 'OUT',
      container: outputSetupRow
    }).input;
    this.outputModeButton = document.createElement('button');
    this.outputModeButton.className = 'router-mode-toggle';
    this.outputModeButton.textContent = this.outputMode;
    outputSetupRow.appendChild(this.outputModeButton);
    controlsContainer.appendChild(outputSetupRow);

    // Input and Output Columns
    this.columnsContainer = document.createElement('div');
    this.columnsContainer.className = 'router-columns';
    this.div.appendChild(this.columnsContainer);

    this.createInputOutputColumns();
  }

  createInputOutputColumns() {
    this.columnsContainer.innerHTML = '';
    this.inputButtons = [];
    this.outputButtons = [];

    // Input Column
    const inputColumn = document.createElement('div');
    inputColumn.className = 'router-column input-column';
    for (let i = 0; i < this.numInputs; i++) {
      const row = document.createElement('div');
      row.className = 'router-row';
      const inputCircleContainer = document.createElement('div');
      inputCircleContainer.className = 'input-circle-container';
      this.addAudioInput({ id: `${this.id}:input_${i}_audio`, container: inputCircleContainer });
      row.appendChild(inputCircleContainer);
      const button = document.createElement('button');
      button.className = 'router-toggle';
      button.classList.toggle('active', this.inputStates[i]);
      row.appendChild(button);
      this.inputButtons.push(button);
      inputColumn.appendChild(row);
    }
    this.columnsContainer.appendChild(inputColumn);

    // Output Column
    const outputColumn = document.createElement('div');
    outputColumn.className = 'router-column output-column';
    for (let i = 0; i < this.numOutputs; i++) {
      const row = document.createElement('div');
      row.className = 'router-row';
      const button = document.createElement('button');
      button.className = 'router-toggle';
      button.classList.toggle('active', this.outputStates[i]);
      row.appendChild(button);
      this.outputButtons.push(button);
      const outputCircleContainer = document.createElement('div');
      outputCircleContainer.className = 'output-circle-container';
      this.createOutputCircle({
        id: `${this.id}:output_${i}_audio`,
        label: `${i + 1}`,
        container: outputCircleContainer,
        index: i
      });
      row.appendChild(outputCircleContainer);
      outputColumn.appendChild(row);
    }
    this.columnsContainer.appendChild(outputColumn);
  }

  initializeAudio(audioCtx) {
    // Input select analyser
    this.inputSelectNode = audioCtx.createAnalyser();
    this.inputSelectNode.fftSize = 32;
    this.inputSelectData = new Float32Array(32);

    // Output select analyser
    this.outputSelectNode = audioCtx.createAnalyser();
    this.outputSelectNode.fftSize = 32;
    this.outputSelectData = new Float32Array(32);
    this.lastInputSelect = 0;
    this.lastOutputSelect = 0;

    // Sum node (GainNode)
    this.sumNode = audioCtx.createGain();
    this.sumNode.gain.value = 1;

    // Input nodes: GainNode for each input
    this.inputNodes = Array(this.numInputs).fill().map(() => {
      const node = audioCtx.createGain();
      node.gain.value = 1;
      return node;
    });

    // Output nodes: GainNode for each output
    this.outputNodes = Array(this.numOutputs).fill().map(() => {
      const node = audioCtx.createGain();
      node.gain.value = 1;
      return node;
    });

    this.inputs = [      
      { id: `${this.id}:inputSelect_audio`, nodeOrParam: this.inputSelectNode },
      { id: `${this.id}:outputSelect_audio`, nodeOrParam: this.outputSelectNode },
      ...Array.from({ length: this.numInputs }, (_, i) => ({
        id: `${this.id}:input_${i}_audio`,
        nodeOrParam: this.inputNodes[i]
      }))
    ];
    this.outputs = Array.from({ length: this.numOutputs }, (_, i) => ({
      id: `${this.id}:output_${i}_audio`,
      node: this.outputNodes[i]
    }));

    super.initializeAudio(audioCtx);

    this.updateRouting();

    // Start analyser loop
    this.updateFrame = requestAnimationFrame(() => this.updateAnalysers());
  }

  updateAnalysers() {
    this.updateFrame = requestAnimationFrame(() => this.updateAnalysers());
    if (!audioCtx || audioCtx.state !== 'running') return;

    // CV select: a CV of N selects input/output N (like pressing its toggle).
    // Only act when the rounded CV changes, and only while a cable is patched,
    // so a steady CV or an unpatched jack never overrides the manual toggles.
    // Input select
    const inputConnected = this.isSelectConnected('inputSelect_audio');
    this.inputSelectNode.getFloatTimeDomainData(this.inputSelectData);
    let inputValue = inputConnected ? Math.round(this.inputSelectData[31]) : 0;
    if (inputValue !== this.lastInputSelect) {
      this.lastInputSelect = inputValue;
      if (inputValue >= 1 && inputValue <= this.numInputs) {
        this.toggleInput(inputValue - 1);
      }
    }

    // Output select
    const outputConnected = this.isSelectConnected('outputSelect_audio');
    this.outputSelectNode.getFloatTimeDomainData(this.outputSelectData);
    let outputValue = outputConnected ? Math.round(this.outputSelectData[31]) : 0;
    if (outputValue !== this.lastOutputSelect) {
      this.lastOutputSelect = outputValue;
      if (outputValue >= 1 && outputValue <= this.numOutputs) {
        this.toggleOutput(outputValue - 1);
      }
    }
  }

  isSelectConnected(selectName) {
    const targetId = `${this.id}:${selectName}:sum`;
    return Array.from(connections.values()).some(dests => dests.includes(targetId));
  }

  toggleInput(index) {
    if (this.inputMode === 'OR' && !this.inputStates[index] ) {
      this.inputStates.fill(false);
      this.inputButtons.forEach(btn => btn.classList.remove('active'));
    }
    this.inputStates[index] = !this.inputStates[index];
    this.inputButtons[index].classList.toggle('active', this.inputStates[index]);
    this.updateRouting();
    saveSettings();
  }

  toggleOutput(index) {
    if (this.outputMode === 'OR' && !this.outputStates[index] ) {
      this.outputStates.fill(false);
      this.outputButtons.forEach(btn => btn.classList.remove('active'));
    }
    this.outputStates[index] = !this.outputStates[index];
    this.outputButtons[index].classList.toggle('active', this.outputStates[index]);
    this.updateRouting();
    saveSettings();
  }

  updateRouting() {
    // Disconnect all nodes
    this.inputNodes.forEach(node => node.disconnect());
    this.sumNode.disconnect();
    //this.outputNodes.forEach(node => node.disconnect());

    // Connect active inputs to sumNode
    this.inputStates.forEach((state, i) => {
      if (state) {
        this.inputNodes[i].connect(this.sumNode);
      }
    });

    // Connect sumNode to active output nodes
    this.outputStates.forEach((state, i) => {
      if (state) {
        this.sumNode.connect(this.outputNodes[i]);
      }
    });
  }

  setupEventListeners() {
    super.setupEventListeners();

    // Input number
    this.setupTextListener(
      this.inputNumInput,
      'numInputs',
      (value) => clamp(value, 1, 16),
      () => this.rebuildColumns()
    );

    // Output number
    this.setupTextListener(
      this.outputNumInput,
      'numOutputs',
      (value) => clamp(value, 1, 16),
      () => this.rebuildColumns()
    );

    // Input mode toggle
    this.inputModeButton.addEventListener('click', () => {
      this.inputMode = this.inputMode === 'AND' ? 'OR' : 'AND';
      this.inputModeButton.textContent = this.inputMode;
      if (this.inputMode === 'OR') {
        const activeIndex = this.inputStates.lastIndexOf(true);
        this.inputStates.fill(false);
        if (activeIndex !== -1) {
          this.inputStates[activeIndex] = true;
        }
        this.inputButtons.forEach((btn, i) => {
          btn.classList.toggle('active', this.inputStates[i]);
        });
        this.updateRouting();
      }
      saveSettings();
    });

    // Output mode toggle
    this.outputModeButton.addEventListener('click', () => {
      this.outputMode = this.outputMode === 'AND' ? 'OR' : 'AND';
      this.outputModeButton.textContent = this.outputMode;
      if (this.outputMode === 'OR') {
        const activeIndex = this.outputStates.lastIndexOf(true);
        this.outputStates.fill(false);
        if (activeIndex !== -1) {
          this.outputStates[activeIndex] = true;
        }
        this.outputButtons.forEach((btn, i) => {
          btn.classList.toggle('active', this.outputStates[i]);
        });
        this.updateRouting();
      }
      saveSettings();
    });

    this.setupColumnListeners();
  }

  rebuildColumns() {
    // 1 is allowed (1xN / Nx1 routers work); keep the count and the shown value consistent
    this.numInputs = clamp(this.numInputs, 1, 16);
    this.numOutputs = clamp(this.numOutputs, 1, 16);
    this.inputNumInput.value = this.numInputs;
    this.outputNumInput.value = this.numOutputs;
    const newNumInputs = this.numInputs;
    const newNumOutputs = this.numOutputs;

    // drop cables to/from inputs/outputs that no longer exist
    const isRemovedPort = (portId) => {
      const [portModuleId, portName] = portId.split(':');
      if (parseInt(portModuleId) !== this.id) return false;
      const m = /^(input|output)_(\d+)_audio$/.exec(portName || '');
      if (!m) return false;
      return parseInt(m[2]) >= (m[1] === 'input' ? this.numInputs : this.numOutputs);
    };
    for (const [sourceId, dests] of Array.from(connections.entries())) {
      if (isRemovedPort(sourceId)) { connections.delete(sourceId); continue; }
      const kept = dests.filter(dest => !isRemovedPort(dest));
      if (kept.length) connections.set(sourceId, kept); else connections.delete(sourceId);
    }

    // Adjust input states
    const newInputStates = Array(newNumInputs).fill(false);
    for (let i = 0; i < Math.min(this.inputStates.length, newNumInputs); i++) {
      newInputStates[i] = this.inputStates[i];
    }
    this.inputStates = newInputStates;

    // Adjust output states
    const newOutputStates = Array(newNumOutputs).fill(false);
    for (let i = 0; i < Math.min(this.outputStates.length, newNumOutputs); i++) {
      newOutputStates[i] = this.outputStates[i];
    }
    this.outputStates = newOutputStates;

    // Destroy old audio nodes
    this.destroyAudio();

    // Rebuild UI
    this.createInputOutputColumns();

    // Reinitialize audio
    if (audioCtx && audioCtx.state === 'running') {
      this.initializeAudio(audioCtx);
    }

    // // Update connections
    // this.inputs = [
      // { id: `${this.id}:inputSelect:audio:sum`, nodeOrParam: this.inputSelectNode },
      // { id: `${this.id}:outputSelect:audio:sum`, nodeOrParam: this.outputSelectNode },
      // ...Array.from({ length: this.numInputs }, (_, i) => ({
        // id: `${this.id}:input${i}:audio:sum`,
        // nodeOrParam: this.inputNodes[i]
      // }))
    // ];
    // this.outputs = Array.from({ length: this.numOutputs }, (_, i) => ({
      // id: `${this.id}:output${i}`,
      // node: this.outputNodes[i]
    // }));
    
    // only wire up the newly rebuilt column buttons/jacks (don't re-add header/setup listeners)
    this.setupColumnListeners();
    this.setupConnectionListeners();
    modules.forEach(module => updateModule(module));
    redrawConnectionLines();
    saveSettings();
  }

  setupColumnListeners() {
    // Input toggle buttons
    this.inputButtons.forEach((button, i) => {
      button.addEventListener('click', () => this.toggleInput(i));
    });

    // Output toggle buttons
    this.outputButtons.forEach((button, i) => {
      button.addEventListener('click', () => this.toggleOutput(i));
    });
  }

  destroyAudio() {
    if (this.inputSelectNode) this.inputSelectNode.disconnect();
    if (this.outputSelectNode) this.outputSelectNode.disconnect();
    if (this.sumNode) {
      this.sumNode.disconnect();
    }
    this.inputNodes.forEach(node => {
      node.disconnect();
    });
    this.outputNodes.forEach(node => {
      node.disconnect();
    });
    if (this.updateFrame) {
      cancelAnimationFrame(this.updateFrame);
      this.updateFrame = null;
    }
    super.destroyAudio();
  }

  serialize() {
    return {
      ...super.serialize(),
      numInputs: this.numInputs,
      numOutputs: this.numOutputs,
      inputMode: this.inputMode,
      outputMode: this.outputMode,
      inputStates: this.inputStates,
      outputStates: this.outputStates
    };
  }
}

class OscillatorModule extends BaseModule {
  constructor(id, posX, posY, hue, sat, savedData = {}) {
    super(id, 'oscillator', posX, posY, hue, sat, savedData);
    this.type = savedData?.type || 'sine';
    this.frequency = savedData?.frequency !== undefined ? parseFloat(savedData.frequency) : 440;
    this.level = savedData?.level !== undefined ? parseFloat(savedData.level) : 1;
    this.detune = savedData?.detune !== undefined ? parseFloat(savedData.detune) : 0;
    this.freqRangeArray = [0, 0.3, 0.4, 0.7, 1];
    this.freqValueArray = [0.01, 1, 50, 200, 5000];
    this.levelRangeArray = [0, 0.5, 0.6, 1];
    this.levelValueArray = [0, 1, 2, 100];
    this.detuneRangeArray = [0, .2, 0.5, .8,1];
    this.detuneValueArray = [-500,-100, 0, 100,500];
    this.createUI();
    this.setupEventListeners();
  }

  createUI() {
    this.createModuleGui('Osc');

    const controlsContainer = document.createElement('div');
    controlsContainer.className = 'rando-controls-container';
    this.div.appendChild(controlsContainer);
    
    this.pType = this.createSelect({
      id: 'type',
      options: ['sine', 'square', 'sawtooth', 'triangle'].map(v => ({ value: v })),
      container: controlsContainer,
      selectedValue: this.type
    });

    this.pFreq = this.createSlider({
      id: `${this.id}:frequency`,
      rangeArray: this.freqRangeArray,
      valueArray: this.freqValueArray,
      value: this.frequency,
      unit: 'Hz',
      hasDropCircle: true,
      paramName: 'freq'
    });

    this.pDetune = this.createSlider({
      id: `${this.id}:detune`,
      rangeArray: this.detuneRangeArray,
      valueArray: this.detuneValueArray,
      value: this.detune,
      unit: 'cents',
      hasDropCircle: true,
      paramName: 'dtune'
    });

    this.pLevel = this.createSlider({
      id: `${this.id}:level`,
      rangeArray: this.levelRangeArray,
      valueArray: this.levelValueArray,
      value: this.level,
      unit: '',
      hasDropCircle: true,
      paramName: 'level'
    });

    this.createOutputCircles([{ id: `${this.id}:audio`, label: 'A' }]);        
  }

  initializeAudio(audioCtx) {
    this.node = audioCtx.createOscillator();
    this.node.type = this.type;
    this.node.frequency.value = 0;
    this.node.detune.value = 0;
    
    this.levelNode = audioCtx.createGain();
    this.levelNode.gain.value = 0;

    this.node.connect(this.levelNode);
    this.node.start();

    this.inputs = [
      { id: `${this.id}:frequency`, nodeOrParam: this.node.frequency },
      { id: `${this.id}:detune`, nodeOrParam: this.node.detune },
      { id: `${this.id}:level`, nodeOrParam: this.levelNode.gain }
    ];
    this.outputs = [
      { id: `${this.id}:audio`, node: this.levelNode }
    ];
    super.initializeAudio(audioCtx);
  }

  setupEventListeners() {
    super.setupEventListeners();
    this.pType.select.addEventListener('change', () => {
      this.type = this.pType.select.value;
      if( this.node?.type ) {
        this.node.type = this.type;
      }
      saveSettings();
    });

    this.setupSliderListener(
      this.pFreq.slider,
      this.pFreq.valueInput,
      'frequency',
      'Hz',
      () => {},
      this.freqRangeArray,
      this.freqValueArray
    );

    this.setupSliderListener(
      this.pDetune.slider,
      this.pDetune.valueInput,
      'detune',
      'cents',
      () => {},
      this.detuneRangeArray,
      this.detuneValueArray
    );

    this.setupSliderListener(
      this.pLevel.slider,
      this.pLevel.valueInput,
      'level',
      '',
      () => {},
      this.levelRangeArray,
      this.levelValueArray
    );
  }

  destroyAudio() {
    if (this.node) {
      this.node.stop();
      this.node.disconnect();
    }
    if (this.levelNode) {
      this.levelNode.disconnect();
    }
    super.destroyAudio();
  }

  serialize() {
    return {
      ...super.serialize(),
      type: this.type,
      frequency: this.frequency,
      detune: this.detune,
      level: this.level
    };
  }
}

class WhiteNoiseModule extends BaseModule {
  constructor(id, posX, posY, hue, sat, savedData = {}) {
    super(id, 'whitenoise', posX, posY, hue, sat, savedData);
    this.level = savedData?.level !== undefined ? parseFloat(savedData.level) : 0.5;
    this.levelRangeArray = [0,1];
    this.levelValueArray = [0,1];
    this.createUI();
    this.setupEventListeners();
  }

  createUI() {
    this.createModuleGui('Noiz');

    this.pLevel = this.createSlider({
      id: `${this.id}:level`,
      rangeArray: this.levelRangeArray,
      valueArray: this.levelValueArray,
      value: this.level,
      unit: '',
      hasDropCircle: true,
      paramName: 'level'
    });

    this.createOutputCircles([{ id: `${this.id}:audio`, label: 'A' }]);        
  }

  initializeAudio(audioCtx) {
    this.node = createWhiteNoiseNode(audioCtx, 4);
    this.node.start();

    this.gainNode = audioCtx.createGain();
    this.gainNode.gain.value = 0;

    this.node.connect(this.gainNode);

    this.inputs = [
      { id: `${this.id}:level`, nodeOrParam: this.gainNode.gain }
    ];
    this.outputs = [
      { id: `${this.id}:audio`, node: this.gainNode }
    ];
    super.initializeAudio(audioCtx);
  }

  setupEventListeners() {
    super.setupEventListeners();
    this.setupSliderListener(
      this.pLevel.slider,
      this.pLevel.valueInput,
      'level',
      '',
      () => {},
      this.levelRangeArray,
      this.levelValueArray
    );
  }

  destroyAudio() {
    if (this.node) {
      this.node.stop();
      this.node.disconnect();
    }
    if (this.gainNode) {
      this.gainNode.disconnect();
    }
    super.destroyAudio();
  }

  serialize() {
    return {
      ...super.serialize(),
      level: this.level
    };
  }
}

class GainModule extends BaseModule {
  constructor(id, posX, posY, hue, sat, savedData = {}) {
    super(id, 'gain', posX, posY, hue, sat, savedData);
    this.gain = savedData?.gain !== undefined ? parseFloat(savedData.gain) : 1;
    this.gainRangeArray = [0, .1, 0.5, .8, 1];
    this.gainValueArray = [-1, 0, 1, 100, 500];
    this.createUI();
    this.setupEventListeners();
  }

  createUI() {
    this.createModuleGui('Gain');

    this.addAudioInput();

    this.pGain = this.createSlider({
      id: `${this.id}:gain`,
      rangeArray: this.gainRangeArray,
      valueArray: this.gainValueArray,
      value: this.gain,
      unit: '',
      hasDropCircle: true,
      paramName: 'gain'
    });

    this.createOutputCircles([{ id: `${this.id}:audio`, label: 'A' }]);        
  }

  initializeAudio(audioCtx) {
    this.node = audioCtx.createGain();
    this.node.gain.value = 0;

    this.inputs = [
      { id: `${this.id}:audio`, nodeOrParam: this.node },
      { id: `${this.id}:gain`, nodeOrParam: this.node.gain }
    ];
    this.outputs = [
      { id: `${this.id}:audio`, node: this.node }
    ];
    super.initializeAudio(audioCtx);
  }

  setupEventListeners() {
    super.setupEventListeners();
    this.setupSliderListener(
      this.pGain.slider,
      this.pGain.valueInput,
      'gain',
      '',
      () => {},
      this.gainRangeArray,
      this.gainValueArray
    );
  }

  serialize() {
    return {
      ...super.serialize(),
      gain: this.gain
    };
  }
}

class FilterModule extends BaseModule {
  constructor(id, posX, posY, hue, sat, savedData = {}) {
    super(id, 'filter', posX, posY, hue, sat, savedData);
    this.type = savedData?.type || 'lowpass';
    this.frequency = savedData?.frequency !== undefined ? parseFloat(savedData.frequency) : 1000;
    this.q = savedData?.q !== undefined ? parseFloat(savedData.q) : 1;
    this.freqRangeArray = [0, 0.4, 1];
    this.freqValueArray = [0, 1000, 20000];
    this.qRangeArray = [0, 0.5, 1];
    this.qValueArray = [0.1, 10, 20];
    this.createUI();
    this.setupEventListeners();
  }

  createUI() {
    this.createModuleGui('Fltr');

    this.addAudioInput();
    
    const controlsContainer = document.createElement('div');
    controlsContainer.className = 'rando-controls-container';
    this.div.appendChild(controlsContainer);

    this.pType = this.createSelect({
      id: 'type',
      options: ['lowpass',
                'highpass',
                'bandpass',
                "lowshelf",
                "highshelf",
                "peaking",
                "notch",
                "allpass"]
                    .map(v => ({ value: v })),
      selectedValue: this.type,
      container: controlsContainer
    });

    this.pFreq = this.createSlider({
      id: `${this.id}:frequency`,
      rangeArray: this.freqRangeArray,
      valueArray: this.freqValueArray,
      value: this.frequency,
      unit: 'Hz',
      hasDropCircle: true,
      paramName: 'freq'
    });

    this.pQ = this.createSlider({
      id: `${this.id}:q`,
      rangeArray: this.qRangeArray,
      valueArray: this.qValueArray,
      value: this.q,
      unit: '',
      hasDropCircle: true,
      paramName: 'Q'
    });

    this.createOutputCircles([{ id: `${this.id}:audio`, label: 'A' }]);        
  }

  initializeAudio(audioCtx) {
    this.node = audioCtx.createBiquadFilter();
    this.node.type = this.type;
    this.node.frequency.value = this.frequency;
    this.node.Q.value = 0;

    this.inputs = [
      { id: `${this.id}:audio`, nodeOrParam: this.node },
      { id: `${this.id}:frequency`, nodeOrParam: this.node.frequency },
      { id: `${this.id}:q`, nodeOrParam: this.node.Q }
    ];
    this.outputs = [
      { id: `${this.id}:audio`, node: this.node }
    ];
    super.initializeAudio(audioCtx);
  }

  setupEventListeners() {
    super.setupEventListeners();
    this.pType.select.addEventListener('change', () => {
      this.type = this.pType.select.value;
      this.node.type = this.type;
      saveSettings();
    });

    this.setupSliderListener(
      this.pFreq.slider,
      this.pFreq.valueInput,
      'frequency',
      'Hz',
      () => {},
      this.freqRangeArray,
      this.freqValueArray
    );

    this.setupSliderListener(
      this.pQ.slider,
      this.pQ.valueInput,
      'q',
      '',
      () => {},
      this.qRangeArray,
      this.qValueArray
    );
  }

  serialize() {
    return {
      ...super.serialize(),
      type: this.type,
      frequency: this.frequency,
      q: this.q
    };
  }  
}

class DistortionModule extends BaseModule {
  constructor(id, posX, posY, hue, sat, savedData = {}) {
    super(id, 'distortion', posX, posY, hue, sat, savedData);
    this.type = savedData?.type || 'clip';
    this.drive = savedData?.drive !== undefined ? parseFloat(savedData.drive) : 10;
    this.mix = savedData?.mix !== undefined ? parseFloat(savedData.mix) : 50;
    this.driveRangeArray = [0, 0.8, 1];
    this.driveValueArray = [0, 30, 50];
    this.mixRangeArray = [0, 0.5, 1];
    this.mixValueArray = [0, 50, 100];
    this.createUI();
    this.setupEventListeners();
  }

  createUI() {
    this.createModuleGui('Dist');

    this.addAudioInput();

    const controlsContainer = document.createElement('div');
    controlsContainer.className = 'rando-controls-container';
    this.div.appendChild(controlsContainer);

    this.pType = this.createSelect({
      id: 'type',
      options: [
        'clip',
        'fuzz',
        'fold',
        'overdrive',
        'bitcrusher',
        'overdrive2'
      ].map(v => ({ value: v })),
      selectedValue: this.type,
      container: controlsContainer
    });

    this.pDrive = this.createSlider({
      id: `${this.id}:drive`,
      rangeArray: this.driveRangeArray,
      valueArray: this.driveValueArray,
      value: this.drive,
      unit: '',
      hasDropCircle: true,
      paramName: 'drive'
    });

    this.pMix = this.createSlider({
      id: `${this.id}:mix`,
      rangeArray: this.mixRangeArray,
      valueArray: this.mixValueArray,
      value: this.mix,
      unit: '%',
      hasDropCircle: true,
      paramName: 'mix'
    });

    this.createOutputCircles([{ id: `${this.id}:audio`, label: 'A' }]);
  }

  makeDistortionCurve({ type = 'clip', mix = 50, drive = 10, samples = 257 }) {
    // odd sample count ensures input 0 maps to an exact center sample (no DC offset on silence)
    if (samples % 2 === 0) {  samples += 1;  }
    const curve = new Float32Array(samples);
    const normalizedMix = mix / 100;

    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      let y;

      let yTransform;
      switch (type) {
        case 'clip':
          yTransform = Math.tanh(x * (1 + normalizedMix * 20 * drive));
          break;
        case 'fuzz':
          if (normalizedMix === 0) {
            yTransform = 0;
          } else {
            const effectiveDrive = drive + 0.1;
            const scale = 1 - Math.exp(-normalizedMix * effectiveDrive);
            yTransform = Math.sign(x) * (1 - Math.exp(-Math.abs(x) * (normalizedMix * effectiveDrive))) / scale;
          }
          break;
        case 'fold':
          yTransform = Math.sin(x * (1 + normalizedMix * drive));
          break;
        case 'overdrive':
          const driveFactor = 1 + normalizedMix * drive * 3;
          const bias = 0.3 * normalizedMix;
          const input = x + bias * Math.sign(x) * x * x;
          yTransform = (input - 0.1 * input * input * input) * driveFactor;
          yTransform = clamp(yTransform, -1, 1);
          break;
        case 'bitcrusher':
          // Scale bit depth from 8 (clean) to 1 (extreme 2-bit) based on drive
          const bitDepth = Math.max(1, Math.floor(8 - normalizedMix * drive * 0.8));
          const step = 2 / (Math.pow(2, bitDepth) - 1);
          // Simulate sample rate reduction by holding samples
          const sampleHold = Math.floor(1 + normalizedMix * drive * 5); // Increase hold for more aliasing
          const shouldHold = i % sampleHold !== 0;
          if (shouldHold && i > 0) {
            yTransform = curve[i - 1]; // Hold previous sample
          } else {
            // Quantize to lower bit depth
            let quantized = Math.round(x / step) * step;
            // Add distortion by amplifying and clipping
            const distortionFactor = 1 + normalizedMix * drive * 2;
            yTransform = Math.tanh(quantized * distortionFactor);
          }
          break;
        case 'overdrive2':
          yTransform = Math.tanh(drive * x) * (1 + 0.5 * Math.abs(x)) - 0.3 * Math.sin(Math.PI * x);
          break;
        default:
          yTransform = x;
      }
      y = (1 - normalizedMix) * x + normalizedMix * clamp(yTransform, -1, 1);
      curve[i] = y;
    }
    curve[(samples - 1) / 2] = 0;
    return curve;
  }

  updateDistortion() {
    if (this.node) {
      this.node.curve = this.makeDistortionCurve({
        type: this.type,
        mix: this.effectiveMix ?? this.mix,
        drive: this.effectiveDrive ?? this.drive
      });
      this.node.oversample = '2x';
    }
  }

  initializeAudio(audioCtx) {
    this.node = audioCtx.createWaveShaper();
    this.node.curve = this.makeDistortionCurve({
      type: this.type,
      mix: this.mix,
      drive: this.drive
    });
    this.node.oversample = '2x';

    // drive/mix are not AudioParams, so read their modulated parameterNodes
    // output with analysers and rebuild the curve when they change
    this.driveInputNode = audioCtx.createAnalyser();
    this.driveInputNode.fftSize = 32;
    this.mixInputNode = audioCtx.createAnalyser();
    this.mixInputNode.fftSize = 32;
    this.paramData = new Float32Array(32);
    this.effectiveDrive = this.drive;
    this.effectiveMix = this.mix;

    this.inputs = [
      { id: `${this.id}:audio`, nodeOrParam: this.node },
      { id: `${this.id}:drive`, nodeOrParam: this.driveInputNode },
      { id: `${this.id}:mix`, nodeOrParam: this.mixInputNode }
    ];
    this.outputs = [
      { id: `${this.id}:audio`, node: this.node }
    ];
    super.initializeAudio(audioCtx);

    this.updateFrame = requestAnimationFrame(() => this.updateModulatedParams());
  }

  readParamInput(analyserNode, fallback) {
    analyserNode.getFloatTimeDomainData(this.paramData);
    const value = this.paramData[31];
    return Number.isFinite(value) ? value : fallback;
  }

  // effective drive/mix = (slider value + sum inputs) * mod inputs.
  // mix is part of each curve formula (not just a dry/wet blend), so the
  // curve is regenerated, only when the effective values actually change.
  updateModulatedParams() {
    this.updateFrame = requestAnimationFrame(() => this.updateModulatedParams());
    if (!audioCtx || audioCtx.state !== 'running' || !this.driveInputNode) {  return;  }

    const drive = Math.max(0, this.readParamInput(this.driveInputNode, this.drive));
    const mix = clamp(this.readParamInput(this.mixInputNode, this.mix), 0, 100);
    if (Math.abs(drive - this.effectiveDrive) > 0.001 || Math.abs(mix - this.effectiveMix) > 0.001) {
      this.effectiveDrive = drive;
      this.effectiveMix = mix;
      this.updateDistortion();
    }
  }

  setupEventListeners() {
    super.setupEventListeners();
    this.pType.select.addEventListener('change', () => {
      this.type = this.pType.select.value;
      this.updateDistortion();
      saveSettings();
    });

    this.setupSliderListener(
      this.pDrive.slider,
      this.pDrive.valueInput,
      'drive',
      '',
      () => this.updateDistortion(),
      this.driveRangeArray,
      this.driveValueArray
    );

    this.setupSliderListener(
      this.pMix.slider,
      this.pMix.valueInput,
      'mix',
      '%',
      () => this.updateDistortion(),
      this.mixRangeArray,
      this.mixValueArray
    );
  }

  destroyAudio() {
    if (this.node) {
      this.node.disconnect();
    }
    this.driveInputNode?.disconnect();
    this.mixInputNode?.disconnect();
    if (this.updateFrame) {
      cancelAnimationFrame(this.updateFrame);
      this.updateFrame = null;
    }
    super.destroyAudio();
  }

  serialize() {
    return {
      ...super.serialize(),
      type: this.type,
      drive: this.drive,
      mix: this.mix
    };
  }
}

// Allow only safe inline formatting tags (b, strong, i, em, u, br, http/https links)
function sanitizeMemoHtml(html) {
  const allowedTags = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'BR', 'A']);
  const dropWithContents = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED']);
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html || '');

  function cleanNode(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      return document.createTextNode(node.nodeValue);
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return null;
    }
    const tag = node.tagName.toUpperCase();
    if (dropWithContents.has(tag)) {
      return null;
    }
    const frag = document.createDocumentFragment();
    if (allowedTags.has(tag)) {
      if (tag === 'A') {
        const href = (node.getAttribute('href') || '').trim();
        if (/^https?:\/\//i.test(href)) {
          const a = document.createElement('a');
          a.href = href;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          node.childNodes.forEach(child => {
            const c = cleanNode(child);
            if (c) a.appendChild(c);
          });
          frag.appendChild(a);
          return frag;
        }
      } else {
        const el = document.createElement(tag.toLowerCase());
        node.childNodes.forEach(child => {
          const c = cleanNode(child);
          if (c) el.appendChild(c);
        });
        frag.appendChild(el);
        return frag;
      }
    }
    node.childNodes.forEach(child => {
      const c = cleanNode(child);
      if (c) frag.appendChild(c);
    });
    return frag;
  }

  const out = document.createDocumentFragment();
  tpl.content.childNodes.forEach(child => {
    const c = cleanNode(child);
    if (c) out.appendChild(c);
  });
  return out;
}

class MemoModule extends BaseModule {
  constructor(id, posX, posY, hue, sat, savedData = {}) {
    super(id, 'memo', posX, posY, hue, sat, savedData);
    this.text = savedData?.text;
    // older saves stored the placeholder markup itself as the text
    if (this.text === '<i>Click to edit</i>') {  this.text = '';  }
    this.width = savedData?.width || '200px';    
    this.createUI();
    this.setupEventListeners();
  }

  createUI() {
    this.createModuleGui('');

    this.header.style.height = '24px';
    
    this.textDiv = document.createElement('div');
    this.textDiv.className = 'memo-text';
    this.renderText();
    this.textDiv.style.width = this.width;
    this.div.appendChild(this.textDiv);
  }

  setupEventListeners() {
    super.setupEventListeners();

    this.textDiv.addEventListener('click', (e) => {
      if (e.target && e.target.closest('a')) {  return;  } // let links open without entering edit mode
      const memoMod = this; 
      const input = document.createElement('textarea');
      input.value = memoMod.text || '';
      input.className = 'memo-text-input';
      input.style.width = memoMod.width;

      memoMod.textDiv.replaceWith(input);
      input.focus();
      
      const endEdit = function(e){        
        if (e && e.target && e.type !="blur" && input.contains(e.target)) return; // Skip our clicks
        
        document.removeEventListener('mousedown', endEdit);
        input.removeEventListener('blur', endEdit);
      
        memoMod.text = input.value;
        memoMod.width = input.style.width;
        memoMod.textDiv.style.width = memoMod.width;
        memoMod.renderText();
        input.replaceWith(memoMod.textDiv);
        
        saveSettings();
      }
    
      document.addEventListener('mousedown', endEdit );      	
      input.addEventListener('blur', endEdit );

      input.addEventListener('keydown', (e) => {
        e.stopPropagation(); // Prevent keys from other controls
        if (e.key === 'Enter' && e.shiftKey) {
          endEdit();
        }
      });
    });
  }

  // safe formatting tags only (b, strong, i, em, u, br, http/https links), with placeholder when empty
  renderText() {
    const isEmpty = !this.text;
    if (isEmpty) {
      this.textDiv.textContent = 'Click to edit';
    } else {
      this.textDiv.replaceChildren(sanitizeMemoHtml(this.text));
    }
    this.textDiv.classList.toggle('memo-placeholder', isEmpty);
  }

  initializeAudio(audioCtx) {
    this.inputs = [];
    this.outputs = [];
    super.initializeAudio(audioCtx);
  }

  updateToMinimize(shouldMinimize) {
    super.updateToMinimize(shouldMinimize);
    this.textDiv.style.width = shouldMinimize ? '120px' : this.width;    
  }
  
  serialize() {
    return {
      ...super.serialize(),
      text: this.text,
      width: this.width
    };
  }
}

window.moduleTypes = [
  { type: 'keyboard', label: 'Keyboard', classConstructor: KeyboardModule, baseHue: 180 },
  { type: 'sequencer', label: 'Sequencer', classConstructor: SequencerModule, baseHue: 200 },
  { type: 'adsr', label: 'ADSR', classConstructor: ADSRModule, baseHue: 220 },
  { type: 'router', label: 'Router', classConstructor: RouterModule, baseHue: 245 },
  { type: 'oscillator', label: 'Oscillator', classConstructor: OscillatorModule, baseHue: 40 },
  { type: 'whitenoise', label: 'WhiteNoise', classConstructor: WhiteNoiseModule, baseHue: 60 },
  { type: 'gain', label: 'Gain', classConstructor: GainModule, baseHue: 150 },
  { type: 'filter', label: 'Filter', classConstructor: FilterModule, baseHue: 115 },
  { type: 'distortion', label: 'Distortion', classConstructor: DistortionModule, baseHue: 90 },
  { type: 'masterout', label: 'MasterOut', classConstructor: MasterOutModule, baseHue: 0 },
  { type: 'visualizer', label: 'Visualizer', classConstructor: VisualizerModule, baseHue: 300 },  
  { type: 'memo', label: 'Memo', classConstructor: MemoModule, baseHue: 0, saturation: 0 }
];

}

{  // init functions

function setupPanAndZoom() {
  let isPanning = false;
  let panStartX = 0;
  let panStartY = 0;
  let panStartLeft = 0;
  let panStartTop = 0;

  // Ensure gridContainer has initial position values
  if (!gridContainer.style.left) gridContainer.style.left = '0px';
  if (!gridContainer.style.top) gridContainer.style.top = '46px'; // Match CSS

  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || (e.target !== gridContainer && e.target !== document.documentElement ) ) {
      return;
    }
    e.preventDefault();
    isPanning = true;
    panStartX = e.clientX;
    panStartY = e.clientY;
    panStartLeft = parseFloat(gridContainer.style.left) || 0;
    panStartTop = parseFloat(gridContainer.style.top) || 46; // Default to CSS value
  });

  document.addEventListener('mousemove', (e) => {
    if (!isPanning) return;
    e.preventDefault();
    const deltaX = e.clientX - panStartX;
    const deltaY = e.clientY - panStartY;

    // Update gridContainer position without boundaries
    gridContainer.style.left = `${panStartLeft + deltaX}px`;
    gridContainer.style.top = `${panStartTop + deltaY}px`;

    // Redraw connection lines to reflect new position
    scheduleRedraw();
  });

  document.addEventListener('mouseup', () => {
    if (isPanning) {
      isPanning = false;
    }
  });

  document.addEventListener('mouseleave', () => {
    if (isPanning) {
      isPanning = false;
    }
  });

  // Throttle redraws for performance
  let redrawScheduled = false;
  function scheduleRedraw() {
    if (!redrawScheduled) {
      redrawScheduled = true;
      requestAnimationFrame(() => {
        redrawConnectionLines();
        redrawScheduled = false;
      });
    }
  }

  // Update grid container size to encompass all modules
  window.updateGridContainerSize = function ( andPosition=false ) {
    const nonMemoModules = modules.filter(module => module.modType !== 'memo');
    if (nonMemoModules.length === 0) {
      gridContainer.style.width = '100%';
      gridContainer.style.height = 'calc(100vh - 140px)';
      return;
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    nonMemoModules.forEach((module) => {
      const rect = module.div.getBoundingClientRect();
      minX = Math.min(minX, module.posX);
      maxX = Math.max(maxX, module.posX + rect.width);
      minY = Math.min(minY, module.posY);
      maxY = Math.max(maxY, module.posY + rect.height);
    });
    
    const padding=40;
    
    let contentWidth = Math.max(maxX - minX + padding, minGridAreaWidth);
    let contentHeight = Math.max(maxY - minY + padding, minGridAreaHeight);
    
    // check and reposition for negative or large gaps
    //   this actually changes module positions and resaves
    //   so we don't want to do it while loading
    if( !loading )
    {    
      let offsetX = 0;
      let offsetY = 0;
      if (minX < padding) {
        offsetX = padding-minX;
      }
      if (minY < padding) {
        offsetY = padding-minY;
      }
      if (minX > padding && maxX>minGridAreaWidth ) {
         offsetX = Math.max( padding-minX, minGridAreaWidth-maxX );
      }
      if (minY > padding && maxY>minGridAreaHeight ) {
        offsetY =Math.max(  padding-minY,  minGridAreaHeight-maxY );
      }

      if (offsetX != 0 || offsetY != 0) {
        modules.forEach((module) => {
          module.posX += offsetX;
          module.posY += offsetY;
          module.div.style.left = `${module.posX}px`;
          module.div.style.top = `${module.posY}px`;
        });
        const currentLeft = parseFloat(gridContainer.style.left) || 0;
        const currentTop = parseFloat(gridContainer.style.top) || 46;
        gridContainer.style.left = `${currentLeft - offsetX}px`;
        gridContainer.style.top = `${currentTop - offsetY}px`;
        
        redrawConnectionLines();
        saveSettings();
      }
    }
    minX = 0;
    maxX = -Infinity;
    minY = 0;
    maxY = -Infinity;
    
    nonMemoModules.forEach((module) => {
      const rect = module.div.getBoundingClientRect();
      minX = Math.min(minX, module.posX);
      maxX = Math.max(maxX, module.posX + rect.width);
      minY = Math.min(minY, module.posY);
      maxY = Math.max(maxY, module.posY + rect.height);
    });
    
    contentWidth = Math.max(maxX - minX + padding, minGridAreaWidth);
    contentHeight = Math.max(maxY - minY + padding, minGridAreaHeight);

    gridContainer.style.width = `${contentWidth}px`;
    gridContainer.style.height = `${contentHeight}px`;
    
    // Set gridContainer size and get content bounds
    if (andPosition) {
      const viewportWidth = window.innerWidth - 80;
      const viewportHeight = window.innerHeight - 86 - 40;

      if (contentWidth <= viewportWidth) {
          const centerX = (window.innerWidth - contentWidth) / 2;
          gridContainer.style.left = `${centerX}px`;
      } else {
          gridContainer.style.left = `${40 - minX}px`;
      }
      
      if (contentHeight <= viewportHeight) {
          const centerY = (window.innerHeight - contentHeight) / 2.5;
          gridContainer.style.top = `${centerY}px`;
      } else {       
          gridContainer.style.top = `${86 - minY}px`;
      }
    }
  }
  
  const headerContainer = document.querySelector('.header-container');
  const controlsContainer = document.querySelector('.controls-container');
  const addModuleContainer = document.querySelector('.add-module-container');

  let buttonZoom = localStorage.getItem('madulor_buttonZoom') || 1;
  let lastZoom = null;
  let isShifted=false;
  
  function updateZoom() {
    
    const zoomLevel = window.devicePixelRatio * (window.visualViewport?.scale || 1);
    if( lastZoom && isShifted ){
      buttonZoom *= zoomLevel/lastZoom;
      localStorage.setItem('madulor_buttonZoom', buttonZoom);
    }
    const inverseZoom = buttonZoom / zoomLevel;
    
    lastZoom = zoomLevel;
    
    headerContainer.style.transform = `scale(${inverseZoom})`;
    controlsContainer.style.transform = `scale(${inverseZoom})`;
    addModuleContainer.style.transform = `translateX(-50%) scale(${inverseZoom})`;       
  }

  window.addEventListener('keydown', (event) => {
    isShifted = event.shiftKey;
  });

  window.addEventListener('keyup', (event) => {
    isShifted = event.shiftKey;
  });
  
  window.addEventListener('resize', updateZoom);
  
  window.addEventListener('scroll', updateZoom);
  
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', updateZoom);
  }
  
  updateZoom();
} setupPanAndZoom();

function initializeWorkControls() {
  const works = getWorkList('clean');
  if (works.length==0) {
    createNewWork();
  }

  updateWorkSelect();
  
  const fileSelect = document.getElementById('fileSelect');

  fileSelect.addEventListener('change', () => {
    const selectedOption = fileSelect.value;
    fileSelect.value = 'file'; // Reset to default
    if (selectedOption === 'import') {
      importFromFile();
    } else if (selectedOption === 'save') {
      saveToFile();
    } else if (selectedOption === 'saveAll') {
      saveAllToFile();
    }
  });

  workNameInput.value = currentWorkName;

  workNameInput.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      const newName = workNameInput.value.trim();
      if (newName && newName !== currentWorkName) {
        updateWorkName(newName);
      }
      workNameInput.blur();
    }
  });

  workSelect.addEventListener('change', () => {
    const selectedWork = workSelect.value;
    if (selectedWork !== 'load') {
      loadWork(selectedWork);
    }
    workSelect.value = 'load';
  });

  newWorkButton.addEventListener('click', () => {
    createNewWork();
  });
  
  deleteWorkButton.addEventListener('click', () => {
    if (deleteWorkButton.textContent === 'Delete') {
      deleteWorkButton.textContent = 'Are you sure?';
      deleteWorkButton.classList.add('confirm');
    } else {
      deleteWork();
    }
  });

  deleteWorkButton.addEventListener('mouseleave', () => {
    if (deleteWorkButton.textContent === 'Are you sure?') {
      deleteWorkButton.textContent = 'Delete';
      deleteWorkButton.classList.remove('confirm');
    }
  });

  const shareButton = document.createElement('button');
  shareButton.id = 'shareButton';
  shareButton.innerHTML = 'Share <i class="material-icons">arrow_outward</i>';
  shareButton.className = 'control-button';
  document.querySelector('.work-controls').appendChild(shareButton);
  shareButton.addEventListener('click', shareWork);  
  
  const exportSoundButton = document.createElement('button');
  exportSoundButton.id = 'exportSoundButton';
  exportSoundButton.innerHTML = 'Sound > JS';
  exportSoundButton.className = 'control-button';
  document.querySelector('.work-controls').appendChild(exportSoundButton);
  exportSoundButton.addEventListener('click', exportSound);  
  
  const minAllButton = document.getElementById('minAllButton');
  minAllButton.addEventListener('click', () => {
    allMinimized = !allMinimized;
    minAllButton.innerHTML = `<i class="material-icons">${allMinimized ? 'keyboard_arrow_up' : 'keyboard_arrow_down'}</i> All`;
    minAllButton.classList.toggle('minimized', allMinimized);
    modules.forEach(module => module.toggleMinimize(module.isMinimized));
    saveSettings();
  });
  
  const spreadOutButton = document.getElementById('spreadOutButton');
  spreadOutButton.addEventListener('click', (e) => { spreadOutModules(e.shiftKey ? 50 : 10);  });
  const gatherInButton = document.getElementById('gatherInButton');
  gatherInButton.addEventListener('click', gatherInModules );
  const pullConsButton = document.getElementById('pullConsButton');
  pullConsButton.addEventListener('click', pullConnectedModules );
  const sortFlowButton = document.getElementById('sortFlowButton');
  sortFlowButton.addEventListener('click', sortFlowModules );

  const workflowXWeights = {
    'keyboard': -1,
    'sequencer': -1,
    'adsr': -0.75,
    'router': 0,
    'oscillator': -0.5,
    'whitenoise': -0.5,    
    'memo': 0,
    'gain': 0,
    'filter': 0.5,
    'distortion': 0.5,
    'visualizer': .9,
    'masterout': 1
  };
  
  function makeModuleRect(module) {
    const rect = module.div.getBoundingClientRect();
    return {
      left: module.posX,
      right: module.posX + rect.width,
      top: module.posY,
      bottom: module.posY + rect.height,
      width: rect.width,
      height: rect.height,
      centerX: module.posX + rect.width / 2,
      centerY: module.posY + rect.height / 2
    };
  }

  function getWeightedCenter(modules) {
    const aspectRatio = window.innerWidth / window.innerHeight;

    // First pass: calculate unweighted center
    let sumX = 0;
    let sumY = 0;
    const count = modules.length;

    modules.forEach(module => {
      const rect = makeModuleRect(module);
      sumX += rect.centerX;
      sumY += rect.centerY;
    });

    const unweightedCenter = {
      x: count ? sumX / count : 0,
      y: count ? sumY / count : 0
    };

    // Second pass: calculate weighted center using distance from unweighted center
    let totalWeight = 0;
    let weightedSumX = 0;
    let weightedSumY = 0;

    modules.forEach(module => {
      const rect = makeModuleRect(module);
      const dist = Math.hypot(
        (rect.centerX - unweightedCenter.x) * aspectRatio,
        rect.centerY - unweightedCenter.y
      );
      const weight = dist || 1; // Avoid division by zero
      weightedSumX += rect.centerX * weight;
      weightedSumY += rect.centerY * weight;
      totalWeight += weight;
    });

    return {
      x: totalWeight ? weightedSumX / totalWeight : 0,
      y: totalWeight ? weightedSumY / totalWeight : 0
    };
  }

  function spreadOutModules(padding=10) {
    const aspectRatio = window.innerWidth / window.innerHeight;
    let hasCollisions = true;
    let iteration = 0;
    const pushDistance = 20;
    const maxIterations = 20;

    function pushModuleOutward(module, center, pushDistance) {
      const rect = makeModuleRect(module);
      const dx = (rect.centerX - center.x) * aspectRatio;
      const dy = rect.centerY - center.y;
      const magnitude = Math.hypot(dx, dy) || 1;

      module.posX += (dx / magnitude) * pushDistance / aspectRatio;
      module.posY += (dy / magnitude) * pushDistance;
      updateModulePosition(module, false);
      return makeModuleRect(module); // Return updated rect
    }
    
    const center = getWeightedCenter(modules);

    while (hasCollisions && iteration < maxIterations) {
      hasCollisions = false;

      // Sort modules by distance from weighted center (farthest first)
      const sortedModules = modules.map(module => {
        const rect = makeModuleRect(module);
        const dist = Math.hypot(
          (rect.centerX - center.x) * aspectRatio,
          rect.centerY - center.y
        );
        return { module, dist, rect };
      }).sort((a, b) => b.dist - a.dist);

      // Loop through modules
      for (let i = 0; i < sortedModules.length; i++) {
        const { module: moduleA, rect: rectA } = sortedModules[i];
        for (let j = i + 1; j < sortedModules.length; j++) {
          const { module: moduleB, rect: rectB } = sortedModules[j];
          if (rectRectOverlap(rectA, rectB, padding)) {
            hasCollisions = true;            
            // Push moduleA outward
            sortedModules[i].rect = pushModuleOutward(moduleA, center, pushDistance);
          }
        }
      }       
      
      iteration++;
    }

    // If no collisions in first iteration, apply a single outward push to all modules
    if (iteration === 1 && !hasCollisions) {
      modules.forEach(module => {
        pushModuleOutward(module, center, pushDistance);
      });
    }

    updateGridContainerSize();
    saveSettings();
  }

  function gatherInModules() {
  const aspectRatio = window.innerWidth / window.innerHeight;
  let canMoveCloser = true;
  let iteration = 0;
  const maxIterations = 5;
  const moveDistance = 20; // Fixed move distance per iteration

  while (canMoveCloser && iteration < maxIterations) {
    canMoveCloser = false;
    const center = getWeightedCenter(modules);

    // Sort modules by distance from weighted center (closest first)
    const sortedModules = modules.map(module => {
      const rect = makeModuleRect(module);
      const dist = Math.hypot(
        (rect.centerX - center.x) * aspectRatio,
        rect.centerY - center.y
      );
      return { module, dist, rect };
    }).sort((a, b) => a.dist - b.dist);

    // Loop through modules, starting with closest
    for (let i = 0; i < sortedModules.length; i++) {
      const { module: moduleA, rect: rectA } = sortedModules[i];

      // Calculate move toward center
      const dx = center.x - rectA.centerX;
      const dy = center.y - rectA.centerY;
      const magnitude = Math.hypot(dx * aspectRatio, dy) || 1;

      // Normalize direction and apply move distance
      const moveX = (dx / magnitude) * moveDistance;
      const moveY = (dy / magnitude) * moveDistance;

      // Reuse test rectangle
      const testRect = {
        left: moduleA.posX,
        right: moduleA.posX + rectA.width,
        top: moduleA.posY,
        bottom: moduleA.posY + rectA.height,
        width: rectA.width,
        height: rectA.height,
        centerX: rectA.centerX,
        centerY: rectA.centerY
      };

      // Test X-only move
      testRect.left = moduleA.posX + moveX / aspectRatio;
      testRect.right = testRect.left + rectA.width;
      testRect.centerX = rectA.centerX + moveX;

      let xHasCollision = false;
      for (let j = 0; j < sortedModules.length; j++) {
        if (i === j) continue;
        const { rect: rectB } = sortedModules[j];
        if (rectRectOverlap(testRect, rectB, 10)) {
          xHasCollision = true;
          break;
        }
      }

      // Reset and test Y-only move
      testRect.left = moduleA.posX;
      testRect.right = moduleA.posX + rectA.width;
      testRect.centerX = rectA.centerX;
      testRect.top = moduleA.posY + moveY;
      testRect.bottom = testRect.top + rectA.height;
      testRect.centerY = rectA.centerY + moveY;

      let yHasCollision = false;
      for (let j = 0; j < sortedModules.length; j++) {
        if (i === j) continue;
        const { rect: rectB } = sortedModules[j];
        if (rectRectOverlap(testRect, rectB, 10)) {
          yHasCollision = true;
          break;
        }
      }

      // Apply moves where possible
      let moved = false;
      if (!xHasCollision) {
        moduleA.posX += moveX / aspectRatio;
        moved = true;
      }
      if (!yHasCollision) {
        moduleA.posY += moveY;
        moved = true;
      }

      if (moved) {
        canMoveCloser = true;
        updateModulePosition(moduleA, false);
        // Update rectA for subsequent collision checks
        sortedModules[i].rect = makeModuleRect(moduleA);
      }
    }

    iteration++;
  }

  updateGridContainerSize();
  saveSettings();
}

  function pullConnectedModules() {
      const aspectRatio = window.innerWidth / window.innerHeight;
      let hasMoved = true;
      let iteration = 0;
      const maxIterations = 10;
      const pullDistance = 20; // Total distance to close per pair
      const halfPullDistance = pullDistance / 2; // Used for Y and default X
      const minDistance = 20; // Minimum desired distance between connected modules

      while (hasMoved && iteration < maxIterations) {
        hasMoved = false;

        // Collect all connected module pairs
        const pairs = [];
        for (const [sourceId, destinations] of connections.entries()) {
          const sourceModuleId = parseInt(sourceId.split(':')[0]);
          const sourceModule = modules.find(mod => mod.id === sourceModuleId);
          if (!sourceModule) continue;

          destinations.forEach(destination => {
            const targetModuleId = parseInt(destination.split(':')[0]);
            const targetModule = modules.find(mod => mod.id === targetModuleId);
            if (targetModule && sourceModule !== targetModule) {
              pairs.push({ source: sourceModule, target: targetModule });
            }
          });
        }

        // Process each pair to pull modules closer
        for (const { source, target } of pairs) {
          const sourceRect = makeModuleRect(source);
          const targetRect = makeModuleRect(target);

          // Calculate distance and direction
          const dx = targetRect.centerX - sourceRect.centerX;
          const dy = targetRect.centerY - sourceRect.centerY;
          const distance = Math.hypot(dx * aspectRatio, dy);
          if (distance < minDistance) continue; // Skip if already close enough

          const magnitude = distance || 1;
          const moveX = (dx / magnitude) * pullDistance;
          const moveY = (dy / magnitude) * pullDistance;

          // Weight X pull based on workflowXWeights
          const weightDiff = (workflowXWeights[source.modType] || 0) - (workflowXWeights[target.modType] || 0);
          let sourceXRatio = 0.5; // Default: split X evenly
          if (weightDiff !== 0) {
            // Map weightDiff (-2 to 2) to sourceXRatio (0 to 1)
            // Negative weightDiff: source is more left, moves less
            // Positive weightDiff: target is more left, source moves more
            sourceXRatio = clamp(0.5 + weightDiff / 4, 0, 1);
          }
          const targetXRatio = 1 - sourceXRatio;

          // Calculate new positions
          const newSourcePosX = source.posX + (moveX * sourceXRatio) / aspectRatio;
          const newSourcePosY = source.posY + moveY * 0.5; // Even Y split
          const newTargetPosX = target.posX - (moveX * targetXRatio) / aspectRatio;
          const newTargetPosY = target.posY - moveY * 0.5; // Even Y split

          const newSourceRect = {
            left: newSourcePosX,
            right: newSourcePosX + sourceRect.width,
            top: newSourcePosY,
            bottom: newSourcePosY + sourceRect.height,
            width: sourceRect.width,
            height: sourceRect.height,
            centerX: newSourcePosX + sourceRect.width / 2,
            centerY: newSourcePosY + sourceRect.height / 2
          };

          const newTargetRect = {
            left: newTargetPosX,
            right: newTargetPosX + targetRect.width,
            top: newTargetPosY,
            bottom: newTargetPosY + targetRect.height,
            width: targetRect.width,
            height: targetRect.height,
            centerX: newTargetPosX + targetRect.width / 2,
            centerY: newTargetPosY + targetRect.height / 2
          };

          // Only check collision between source and target
          if (!rectRectOverlap(newSourceRect, newTargetRect, 10)) {
            source.posX = newSourcePosX;
            source.posY = newSourcePosY;
            target.posX = newTargetPosX;
            target.posY = newTargetPosY;
            updateModulePosition(source, false);
            updateModulePosition(target, false);
            hasMoved = true;
          }
        }

        iteration++;
      }

      updateGridContainerSize();
      saveSettings();
    }

  function sortFlowModules() {
    const aspectRatio = window.innerWidth / window.innerHeight;
    const moveDistance = 20; // Fixed nudge distance

    // Calculate current X extent based on module centers
    let minX = Infinity;
    let maxX = -Infinity;
    const moduleData = modules.map(module => {
      const rect = makeModuleRect(module);
      minX = Math.min(minX, rect.centerX);
      maxX = Math.max(maxX, rect.centerX);
      return { module, rect };
    });

    if (moduleData.length === 0) return;

    const extentWidth = maxX - minX;
    if (extentWidth === 0) return; // Avoid division by zero

    // Map workflowXWeights (-1 to 1) to X positions within [minX, maxX]
    const weightRange = 2; // From -1 to 1
    const weightToX = weight => {
      // Normalize weight from [-1, 1] to [0, 1], then scale to [minX, maxX]
      const normalized = (weight + 1) / weightRange;
      return minX + normalized * extentWidth;
    };

    // Nudge each module towards its target X based on workflowXWeights
    moduleData.forEach(({ module, rect }) => {
      const weight = workflowXWeights[module.modType] || 0;
      const targetX = weightToX(weight);
      const currentCenterX = rect.centerX;
      const dx = targetX - currentCenterX;

      // Calculate nudge direction and distance
      const magnitude = Math.abs(dx) || 1;
      const nudgeX = (dx / magnitude) * moveDistance;

      // Ensure the nudge doesn't push beyond minX or maxX
      let newCenterX = currentCenterX + nudgeX;
      newCenterX = clamp(newCenterX, minX, maxX);

      // Update module position
      module.posX += (newCenterX - currentCenterX) / aspectRatio;
      updateModulePosition(module, false);
    });

    updateGridContainerSize();
    saveSettings();
  }
      
}

function createModuleButtons() {
  moduleTypes.forEach(module => {
    const button = document.createElement('button');
    button.id = `add${module.type.charAt(0).toUpperCase() + module.type.slice(1)}`;
    button.textContent = module.label;
    button.style.setProperty('--module-hue', module.baseHue);
    button.style.setProperty('--module-sat', module.saturation!=undefined ? module.saturation : 50);
    
    addModuleContainer.appendChild(button);
    button.addEventListener('mousedown', (e) => {
      if( movingModule ){  return;  }      
      addModule(module.type, {}, e);
    });
  });
}

function setupConnectionDragDrop() {
  window.tempLine = null;
  window.draggingConnection = null;
  window.currentDropCircle = null;
  document.addEventListener('mousemove', (e) => {
    if ( draggingConnection!=null) {
      const gridRect = gridContainer.getBoundingClientRect();
      updateSvgLine( tempLine, e.clientX - gridRect.left, e.clientY - gridRect.top);
      
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.drop-circle');
      if (target !== currentDropCircle) {
        if (currentDropCircle) {
          currentDropCircle.classList.remove('drag-over');
        }
        if (target) {
          target.classList.add('drag-over');
        }
        currentDropCircle = target;
      }
    }
  });

  document.addEventListener('mouseup', (e) => {
    if ( draggingConnection!=null ) {        
      draggingConnection.classList.remove('dragging');
      if (tempLine) {
        tempLine.remove();
        tempLine = null;
      }
      
      if (currentDropCircle) {
        currentDropCircle.classList.remove('drag-over');
      }
      
      const sourceId = draggingConnection.dataset.source;
      // Temporarily hide tempLine to detect element under cursor
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.drop-circle');
      if (target) {
        const targetId = target.dataset.target;
        let destinations = connections.get(sourceId) || [];
        if (!destinations.includes(targetId)) {  //don't duplicate
          destinations.push(targetId);
        }
        if (destinations.length === 0) {
          connections.delete(sourceId);
        } else {
          connections.set(sourceId, destinations);
        }
        updateModule(sourceId);
        updateModule(targetId);
        saveSettings();
      }
      
      draggingConnection = null;
      redrawConnectionLines();
    }
  });
} setupConnectionDragDrop();
  
function setupModuleHeaderDragDrop() {
  window.movingModule = null;
  
  document.addEventListener('mousemove', (e) => {
    if( ! movingModule )  return; 
    if (e.clientX === 0 && e.clientY === 0)  return;
    
    const gridRect = gridContainer.getBoundingClientRect();
    movingModule.posX = e.clientX - gridRect.left - movingModule.dragstartX;
    movingModule.posY = e.clientY - gridRect.top - movingModule.dragstartY;
    updateModulePosition( movingModule, !movingModule.firstPlace );
  });

  document.addEventListener('mouseup', () => {
    if( !movingModule )  return;
    
    //if first place from the button, we let them mouseup
    //  and leave drag on for a click place
    if ( movingModule.firstPlace ){    
      const moduleRect = movingModule.div.getBoundingClientRect();    
      if( moduleRect.bottom > window.innerHeight ) {
        return;
      }else{
        movingModule.firstPlace=false;
      }
    }
      
    updateModulePosition(movingModule);
    saveSettings();
    
    movingModule.div.classList.remove('dragging');
    movingModule=null;
  });
}  setupModuleHeaderDragDrop();

function setupLineCutsAndInfo() {
  window.isCtrlPressed = false;

  function setCtrlState(on) {
    isCtrlPressed = on;
    const lines = connectionLines.querySelectorAll('.connection-line');
    lines.forEach(line => {
      if (on) {
        line.classList.add('cuttable');
      } else {
        line.classList.remove('cuttable');
      }
    });
  }

  document.addEventListener('keydown', (event) => {
    setCtrlState(event.ctrlKey);
  });

  document.addEventListener('keyup', (event) => {
    setCtrlState(event.ctrlKey);
  });

  window.addEventListener('blur', () => {
    setCtrlState(false);
  });

  showDebugInfo = function(event, sourceId, destination) {
    let debugInfo = document.getElementById('debugInfo');
    if (!debugInfo) {
      debugInfo = document.createElement('div');
      debugInfo.id = 'debugInfo';
      debugInfo.className = 'debug-info';
      document.body.appendChild(debugInfo);
    }

    const sourceModule = modules.find(mod => sourceId.startsWith(`${mod.id}:`));
    const destModule = modules.find(mod => destination.startsWith(`${mod.id}:`));
    const sourceParam = sourceId.split(':')[1];
    const [destId, destParam, mode] = destination.split(':');
    const sourceLabel = sourceModule ? `${sourceModule.id} ${sourceModule.modType} : ${sourceParam}` : sourceId;
    const destLabel = destModule ? `${destId} ${destModule.modType} : ${destParam} (${mode})` : destination;

    const isMuted = mutes.includes(`${sourceId}:out`) || mutes.includes(destination);
    const connectString = isMuted ? "↓ muted ↓" : "↓ ↓ ↓";
    debugInfo.innerHTML = `${sourceLabel}<br>${connectString}<br>${destLabel}`;
    debugInfo.style.display = 'block';
    debugInfo.style.borderColor = sourceModule ? `hsl(${sourceModule.hue}, 50%, 60%)` : '#555555';
    debugInfo.style.color = sourceModule ? `hsl(${destModule.hue}, 40%, 70%)` : '#555555';
    updateDebugInfoPosition(event);
  }

  updateDebugInfoPosition = function(event) {
    const debugInfo = document.getElementById('debugInfo');
    if (debugInfo) {
      const scrollX = window.scrollX || document.documentElement.scrollLeft;
      const scrollY = window.scrollY || document.documentElement.scrollTop;
      debugInfo.style.left = `${event.clientX + scrollX + 10}px`;
      debugInfo.style.top = `${event.clientY + scrollY + 10}px`;
    }
  }

  hideDebugInfo = function() {
    const debugInfo = document.getElementById('debugInfo');
    if (debugInfo) {
      debugInfo.style.display = 'none';
    }
  }
  
}  setupLineCutsAndInfo();

startButton.addEventListener('mousedown', async (e) => {
  if (!audioCtx) {
    e.stopPropagation();
    await initializeAudioContext();
    startButton.textContent = 'WebAudio On';    
    startButton.classList.toggle('stop', false);
    startButton.style.boxShadow = `0px 0px 6px #77bb77cc`;
    for(let i=0;i<4;i++){  setRandomTitleColors();  } 
    titlecolorer = createAudioTimedLoop( audioCtx, setRandomTitleColors, 1 );
    titlecolorer.start();
    
    document.removeEventListener('mousedown', startAudio);
    document.removeEventListener('keydown', startAudio);
  } else if (audioCtx.state === 'running') {
    await audioCtx.suspend();   
    startButton.classList.toggle('stop', true);
    startButton.textContent = 'WebAudio Off';
    
    resetTitleColors();
    startButton.style.boxShadow = ``;
    titlecolorer.stop();
  } else {
    await audioCtx.resume();
    modules.forEach(module => {
      module.destroyAudio();
      module.initializeAudio(audioCtx);
    });
    modules.forEach(module => updateModule(module));
    startButton.textContent = 'WebAudio On';
    startButton.classList.toggle('stop', false);
    startButton.style.boxShadow = `0px 0px 6px #77bb77cc`;
    for(let i=0;i<4;i++){  setRandomTitleColors();  } 
    titlecolorer = createAudioTimedLoop( audioCtx, setRandomTitleColors, 1 );
    titlecolorer.start();
  }
});

isInterfaceHidden = false;
const headerContainer = document.querySelector('.header-container');
const controlsContainer = document.querySelector('.controls-container');
const addModuleContainer = document.querySelector('.add-module-container');
document.addEventListener('keydown', (e) => {
  //space only for start/stops
  if (e.code === 'Space') {      
    if (!audioCtx || audioCtx.state!='running') {
      startButton.click();
    }
    e.preventDefault();
    e.stopPropagation();
  }else
  if (e.key === 'Tab') {
    e.preventDefault();
    e.stopPropagation();
    isInterfaceHidden = !isInterfaceHidden;
   
    headerContainer.classList.toggle('hidden', isInterfaceHidden);
    controlsContainer.classList.toggle('hidden', isInterfaceHidden);
    addModuleContainer.classList.toggle('hidden', isInterfaceHidden);
  }
  
  
});

}

{  // modules funcs

function addModule(type, savedData = {}, buttonAdd = null) {
  const id = savedData.id !== undefined ? savedData.id : nextModuleId++;      
  let posX = savedData.posX !== undefined ? savedData.posX : 0;
  let posY = savedData.posY !== undefined ? savedData.posY : 0;
  const moduleType = moduleTypes.find(mt => mt.type === type);

  if (buttonAdd) {
    const gridRect = gridContainer.getBoundingClientRect();
    posX = buttonAdd.clientX - gridRect.left - 140;
    posY = buttonAdd.clientY - gridRect.top - 20;
  }
  
  const ModuleClass = moduleType.classConstructor;
  const module = new ModuleClass(id, posX, posY, moduleType.baseHue, moduleType.saturation, savedData);

  modulesContainer.appendChild(module.div);
  modules.push(module);  

  module.firstPlace = buttonAdd!=null;
  
  if (module.firstPlace) {
    module.div.classList.add('dragging');
    movingModule=module;
    module.firstPlace=true;
    module.dragstartX = 140;
    module.dragstartY = 20;
  }  

  updateModulePosition(module,!module.firstPlace);
  
  if (audioCtx && audioCtx.state === 'running') {
    module.initializeAudio(audioCtx);  
  }
}

function updateModule(idOrModule) {
  let module;
  if (typeof idOrModule === 'string') {
    const moduleId = idOrModule.split(':')[0];
    module = modules.find(mod => mod.id === parseInt(moduleId));
  } else {
    module = idOrModule;
  }

  if (module) {
    module.connectNodes(connections, modules);
    module.updateUI();
  }
}

function updateModulePosition(module,updateGridContainer=true) {
  module.div.style.left = `${module.posX}px`;
  module.div.style.top = `${module.posY}px`;
  module.div.style.zIndex = module.zIndex;
  redrawConnectionLines();
  if( updateGridContainer ){
    updateGridContainerSize();
  }
}

function deleteModule(id) {
  const module = modules.find(mod => mod.id === id);
  if (!module) return;

  module.destroy();
  modules = modules.filter(mod => mod.id !== id);
  
  // remove any mutes
  const moduleMutePrefix = `${id}:`;
  for (let i = mutes.length - 1; i >= 0; i--) {
    if (mutes[i].startsWith(moduleMutePrefix)) {
      mutes.splice(i, 1);
    }
  }
  
  const modulesToUpdate = new Set();
  for (const [sourceId, destinations] of connections.entries()) {
    const sourceModuleId = parseInt(sourceId.split(':')[0]);
    if (sourceModuleId === id) {
      connections.delete(sourceId);
    } else {
      const filteredDestinations = destinations.filter(dest => !dest.startsWith(`${id}:`));
      if (filteredDestinations.length !== destinations.length) {
        modulesToUpdate.add(sourceModuleId);
        if (filteredDestinations.length === 0) {
          connections.delete(sourceId);
        } else {
          connections.set(sourceId, filteredDestinations);
        }
      }
    }
    destinations.forEach(dest => {
      const targetModuleId = parseInt(dest.split(':')[0]);
      if (targetModuleId === id) {
        modulesToUpdate.add(sourceModuleId);
      }
    });
  }

  modulesToUpdate.forEach(moduleId => updateModule(moduleId.toString()));

  redrawConnectionLines();
  updateGridContainerSize();
  saveSettings();
}

}

{  // connection lines
function createConnectionLine(module, sourceId, destination, sourceRect, targetRect, gridRect) {
  const line = createSvgLine(sourceRect, targetRect, gridRect, module.hue);
  if (isCtrlPressed) {
    line.classList.add('cuttable');
  }  
  line.dataset.sourceId = sourceId;
  line.dataset.destination = destination;
  
  line.addEventListener('mouseenter', (e) => {
    if (isCtrlPressed) {
      showDebugInfo(e, sourceId, destination);
    }
  });
  line.addEventListener('mousemove', (e) => {
    if (isCtrlPressed) {
      updateDebugInfoPosition(e);
    }
  });
  line.addEventListener('mouseleave', () => {
    hideDebugInfo();
  });
  
  return line;
}

const lidDroop = 5/50;

function createSvgLine(sourceRect, targetRect, gridRect, hue) {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.style.stroke = `hsla(${hue}, 50%, 50%, .8)`;
  path.style.strokeLinecap = 'round';

  const sourceCenterX = sourceRect.left + sourceRect.width / 2;
  const sourceCenterY = sourceRect.top + sourceRect.height / 2;
  const targetCenterX = targetRect.left + targetRect.width / 2;
  const targetCenterY = targetRect.top + targetRect.height / 2;

  const dx = targetCenterX - sourceCenterX;
  const dy = targetCenterY - sourceCenterY;
  const length = Math.sqrt(dx * dx + dy * dy);
  const unitDx = length > 0 ? dx / length : 0;
  const unitDy = length > 0 ? dy / length : 0;

  const sOffset = 6;
  const dOffset = 5;
  const sourceOffsetX = unitDx * sOffset;
  const sourceOffsetY = unitDy * sOffset;
  const targetOffsetX = unitDx * dOffset;
  const targetOffsetY = unitDy * dOffset;

  const startX = Math.floor(sourceCenterX - gridRect.left + sourceOffsetX) - 1;
  const startY = Math.floor(sourceCenterY - gridRect.top + sourceOffsetY) - 1;
  const endX = Math.floor(targetCenterX - gridRect.left - targetOffsetX) - 1;
  const endY = Math.floor(targetCenterY - gridRect.top - targetOffsetY) - 1;

  const midX = (startX + endX) / 2;
  const midY = (startY + endY) / 2 + length*lidDroop;

  const pathData = `M ${startX} ${startY} Q ${midX} ${midY} ${endX} ${endY}`;
  path.setAttribute('d', pathData);

  path.classList.add('connection-line');
  path.style.visibility = 'visible';
  return path;
}

function updateSvgLine( line, endX, endY ) {
  const pathData = line.getAttribute('d');
  const startX = parseFloat(pathData.match(/M\s+([\d.-]+)/)[1]);
  const startY = parseFloat(pathData.match(/M\s+[\d.-]+\s+([\d.-]+)/)[1]);
  
  const length = Math.sqrt( (endX - startX)**2 + (endY - startY)**2 );

  const midX = (startX + endX) / 2;
  const midY = (startY + endY) / 2 + length*lidDroop;
  
  line.setAttribute('d', `M ${startX} ${startY} Q ${midX} ${midY} ${endX} ${endY}`);
}

function highlightConnectionLines(sourceId, targetId) {
  const lines = connectionLines.querySelectorAll('.connection-line');
  lines.forEach(line => {
    if ((sourceId && line.dataset.sourceId === sourceId) || 
        (targetId && line.dataset.destination === targetId)) {
       line.classList.add('highlighted');
    }
  });
}

function unhighlightConnectionLines() {
  const lines = connectionLines.querySelectorAll('.connection-line');
  lines.forEach(line => {
    const [moduleId] = line.dataset.sourceId.split(':');
    const module = modules.find(mod => mod.id === parseInt(moduleId));
    if (module) {
      line.classList.remove('highlighted');
    }
  });
}

function redrawConnectionLines() {
  connectionLines.innerHTML = '';
  for (const [sourceId, destinations] of connections.entries()) {
    const [moduleId] = sourceId.split(':');
    const module = modules.find(mod => mod.id === parseInt(moduleId));
    if (!module) continue;

    destinations.forEach(destination => {
      if (!modules.find(mod => destination.startsWith(`${mod.id}:`))) {
        return;
      }
      const sourceCircle = module.div.querySelector(`.drag-circle[data-source="${sourceId}"]`);
      if (!sourceCircle) return;

      const [targetId] = destination.split(':');
      const targetModule = modules.find(mod => mod.id === parseInt(targetId));
      if (targetModule) {
        const targetCircle = targetModule.div.querySelector(`.drop-circle[data-target="${destination}"]`);
        if (targetCircle) {
          const sourceRect = sourceCircle.getBoundingClientRect();
          const targetRect = targetCircle.getBoundingClientRect();
          const gridRect = gridContainer.getBoundingClientRect();
          const line = createConnectionLine(module, sourceId, destination, sourceRect, targetRect, gridRect);
          if (mutes.includes(`${sourceId}:out`) || mutes.includes(destination)) {
            line.classList.add('muted');
          }
          line.style.visibility = 'visible';
          line.addEventListener('click', () => deleteConnection(sourceId, destination));
          connectionLines.appendChild(line);
        }
      }
    });
  }
}

function deleteConnection(sourceId, destination) {
  const destinations = connections.get(sourceId) || [];
  connections.set(sourceId, destinations.filter(dest => dest !== destination));
  if (connections.get(sourceId).length === 0){
    connections.delete(sourceId);
  }
  updateModule(sourceId);
  updateModule(destination);
  redrawConnectionLines();
  hideDebugInfo(); 
  saveSettings();
}

}

{  // projects
function getWorkList(clean) {
  let works = JSON.parse(localStorage.getItem('madulor_works') || '[]');      
  if(clean){
    works = works.filter(work => localStorage.getItem(`madulor_${work}`) !== null);
    localStorage.setItem('madulor_works', JSON.stringify(works));
  }
  return works;
}

function updateWorkSelect() {
  works = getWorkList();
  workSelect.innerHTML = '';
  
  let option = document.createElement('option');
  option.value = 'load';
  option.textContent = 'Load';
  workSelect.appendChild(option);

  works.forEach(work => {
    option = document.createElement('option');
    option.value = work;
    option.textContent = work;
    if (work === currentWorkName) option.selected = true;
    workSelect.appendChild(option);
  });
  workSelect.value = 'load';
}

function updateWorkName(newName) {
  let works = getWorkList();
  if (works.includes(newName)) {        
    workNameInput.value = currentWorkName;
    return;
  }

  works = works.map(w => w === currentWorkName ? newName : w);
  localStorage.setItem('madulor_works', JSON.stringify(works));

  const workData = localStorage.getItem(`madulor_${currentWorkName}`);
  if (workData) {
    localStorage.setItem(`madulor_${newName}`, workData);
    localStorage.removeItem(`madulor_${currentWorkName}`);
  }

  currentWorkName = newName;
  workNameInput.value = currentWorkName;
  localStorage.setItem('madulor_current_work', currentWorkName);
  updateWorkSelect();  
  saveSettings();
}

function createNewWork() {
  let works = JSON.parse(localStorage.getItem('madulor_works') || '[]');
  let newName = 'ProJek ' + (works.length + 1);
  let counter = 1;
  while (works.includes(newName)) {
    newName = 'ProJek ' + (works.length + 1 + counter);
    counter++;
  }
  
  works.unshift(newName);
  localStorage.setItem('madulor_works', JSON.stringify(works));
  localStorage.setItem('madulor_current_work', newName);
  
  currentWorkName = newName;
  workNameInput.value = currentWorkName;
  updateWorkSelect();

  modules.forEach(module => module.destroy());
  modules = [];
  connections.clear();
  nextModuleId = 0;
  document.documentElement.dataset.moduleIndex = '0';
  modulesContainer.innerHTML = '';
  connectionLines.innerHTML = '';

  saveSettings();
  loadSettings();
}

function loadWork(workName) {
  modules.forEach(module => module.destroy());
  modules = [];
  connections.clear();
  modulesContainer.innerHTML = '';
  connectionLines.innerHTML = '';

  currentWorkName = workName;
  workNameInput.value = currentWorkName;
  workSelect.value = currentWorkName;
  localStorage.setItem('madulor_current_work', currentWorkName);
  
  works = getWorkList('clean'); //will delete blank project we switched from
  //move to front;
  works = [workName, ...works.filter(w => w !== workName)];
  localStorage.setItem('madulor_works', JSON.stringify(works));
  updateWorkSelect();      
  
  loadSettings();
  
  setRandomTitleColors();

  if (audioCtx && audioCtx.state === 'running') {
    modules.forEach(module => module.initializeAudio(audioCtx));
    modules.forEach(module => updateModule(module));        
  }
}

function loadWorkFromUrl() {
  const urlParams = new URLSearchParams(window.location.search);
  const workData = urlParams.get('work');
  if (workData) {
    try {
      const decodedData = decodeURIComponent(workData);
      const work = JSON.parse(decodedData);
      //save as a new item
      let works = getWorkList();
      let newName = work.name;
      let counter = 1;
      while (works.includes(newName)) {
        newName = `${work.name} (${counter})`;
        counter++;
      }
      work.name = newName;
      localStorage.setItem(`madulor_${work.name}`, JSON.stringify(work));
      works.unshift(newName);
      //add to ours and set as current so it will load
      localStorage.setItem('madulor_works', JSON.stringify(works));
      localStorage.setItem('madulor_current_work', work.name);
      // Clear the work parameter and reload the page
      const newUrl = window.location.pathname;
      window.location.replace(newUrl);
    } catch (error) {
      console.error('Error loading work from URL:', error);
    }
  }
}

function shareWork() {
  const workData = localStorage.getItem(`madulor_${currentWorkName}`);
  if (!workData) return;
  const work = JSON.parse(workData);
  work.name = currentWorkName; // Ensure name is included
  const workJson = JSON.stringify(work);
  const encodedWork = encodeURIComponent(workJson);
  const shareUrl = `${window.location.origin}${window.location.pathname}?work=${encodedWork}`;
  
  navigator.clipboard.writeText(shareUrl).then(() => {
    const oLabel = shareButton.innerHTML;
    shareButton.innerHTML = 'Shared Link Copied to Clipboard';
    shareButton.classList.add('copied');
    setTimeout(() => {
      shareButton.innerHTML = oLabel;
      shareButton.classList.remove('copied');
    }, 1500);
  }).catch(err => {
    console.error('Failed to copy to clipboard:', err);
  });
}

function deleteWork() {
  localStorage.removeItem(`madulor_${currentWorkName}`);
  
  getWorkList('clean');
  updateWorkSelect();
  
  if (works.length > 0) {
    loadWork(works[0]);
  } else {
    createNewWork();
  }

  deleteWorkButton.textContent = 'Delete';
  deleteWorkButton.classList.remove('confirm');
}
}

{  // load and save
function saveSettings() {
  if(loading){  return;  }
  if (modules.length === 0 || (modules.length === 1 && modules[0].modType ==='masterout')) {
    return;
  }

  const moduleSettings = modules.map(mod => mod.serialize());
  
  const work = {
    name: currentWorkName,
    modules: moduleSettings,
    connections: Object.fromEntries(connections),
    mutes: mutes
  };
  
  localStorage.setItem(`madulor_${currentWorkName}`, JSON.stringify(work));
}

window.loading=false;
function loadSettings() {
  loading=true;
  const work = JSON.parse(localStorage.getItem(`madulor_${currentWorkName}`) || '{}');
  
  const savedModules = work.modules || [];
  let savedConnections = work.connections || Object.fromEntries(new Map());        
  const savedMutes = work.mutes || [];
  
  let maxIndex = parseInt(document.documentElement.dataset.moduleIndex) || 0;
  
  savedModules.forEach(mod => {
    //const modType = mod.modType!=undefined ? mod.modType : mod.type;    
    addModule(mod.modType, mod);
    maxIndex = Math.max(maxIndex, mod.id);
  });
  document.documentElement.dataset.moduleIndex = maxIndex;
  nextModuleId = maxIndex + 1;
  
  this.updateZIndex();
  
  // Convert old id:param connections to id:param:sum
  const updatedConnections = {};
  for (const [sourceId, destinations] of Object.entries(savedConnections)) {
    updatedConnections[sourceId] = destinations.map(dest =>
      dest.includes(':sum') || dest.includes(':mod') ? dest : `${dest}:sum`
    );
  }
  savedConnections = updatedConnections;

  for (const [sourceId, destinations] of Object.entries(savedConnections)) {
    connections.set(sourceId, destinations);        
  }
  
  mutes.length = 0;
  mutes.push(...savedMutes);

  if (modules.length === 0) {    
    addModule('masterout', { posX: minGridAreaWidth - 285, posY: 30 });  
  }
  
  // make sure the next added module gets a fresh id (e.g. after a fresh
  // project created Master Out, or when loadSettings runs more than once)
  modules.forEach(module => {
    nextModuleId = Math.max(nextModuleId, module.id + 1);
  });

  modules.forEach(module =>  module.updateUI());
  
  updateGridContainerSize('andPosition');    
  redrawConnectionLines();
  
  loading=false;
}

function importFromFile() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json';
  input.onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = JSON.parse(event.target.result);
        if (Array.isArray(data)) {
          // Importing multiple works
          data.forEach(work => {
            if (work.name && !getWorkList().includes(work.name)) {
              localStorage.setItem(`madulor_${work.name}`, JSON.stringify(work));
              let works = getWorkList();
              works.push(work.name);
              localStorage.setItem('madulor_works', JSON.stringify(works));
            }
          });
        } else if (data.name) {
          // Importing single work
          if (!getWorkList().includes(data.name)) {
            localStorage.setItem(`madulor_${data.name}`, JSON.stringify(data));
            let works = getWorkList();
            works.push(data.name);
            localStorage.setItem('madulor_works', JSON.stringify(works));
            loadWork(data.name);
          }
        }
        updateWorkSelect();
      } catch (error) {
        console.error('Error importing file:', error);
      }
    };
    reader.readAsText(file);
  };
  input.click();
}

function saveToFile() {
  const workData = localStorage.getItem(`madulor_${currentWorkName}`);
  if (!workData) return;
  const work = JSON.parse(workData);
  const blob = new Blob([JSON.stringify(work, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${currentWorkName}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function saveAllToFile() {
  const works = getWorkList().map(name => {
    const workData = localStorage.getItem(`madulor_${name}`);
    if (workData) {
      const work = JSON.parse(workData);
      return work;
    }
    return null;
  }).filter(work => work !== null);
  
  const now = new Date();
  const formattedDate = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`;
  const blob = new Blob([JSON.stringify(works, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `all_works_${formattedDate}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

}

{  // audio funcs
window.initializeAudioContext = async function() {
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  await audioCtx.audioWorklet.addModule('./Modular-AdsrNode.js');
  modules.forEach(module => module.initializeAudio(audioCtx));
  modules.forEach(module => updateModule(module));
  
  //window.smallAudioTime = 720 / audioCtx.sampleRate; 
  window.smallAudioTime = 16 / audioCtx.sampleRate; 
}

function createWhiteNoiseNode(audioContext, length) {
  const bufferSize = Math.round(length * audioContext.sampleRate);
  const buffer = audioContext.createBuffer(1, bufferSize, audioContext.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  const source = audioContext.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  return source;
}

}

{  // misc MoD-U-LaR functions
const nonMemoModuleTypes = moduleTypes.filter(mt => mt.type !== 'memo');
const availableHues = nonMemoModuleTypes.map(mt => mt.baseHue);

const larPart = document.getElementById('lar-part');
const uPart = document.getElementById('u-part');
const modPart = document.getElementById('mod-part');
const workNameInput = document.getElementById('workNameInput');
  
setRandomTitleColors = function() {  
  const larHue = larPart.dataset.hue;
  const uHue = uPart.dataset.hue;
  const modHue = modPart.dataset.hue;
  const workHue = workNameInput.dataset.hue;
  const currentHues = [uHue, modHue, larHue, workHue].filter(h => h);
  const remainingHues = availableHues.filter(hue => !currentHues.includes(hue.toString()));
  const newHue = remainingHues[Math.floor(Math.random() * remainingHues.length)];

  workNameInput.style.color = larHue ? `hsl(${larHue}, 60%, 50%)` : '';
  workNameInput.dataset.hue = larHue;
  larPart.style.color = uHue ? `hsl(${uHue}, 60%, 50%)` : '';
  larPart.style.textShadow = `0px 0px 4px hsla(${uHue}, 60%, 70%, .9)`;
  larPart.dataset.hue = uHue;
  uPart.style.color = modHue ? `hsl(${modHue}, 60%, 50%)` : '';
  uPart.style.textShadow = `0px 0px 4px hsla(${modHue}, 60%, 70%, .9)`;
  uPart.dataset.hue = modHue;
  modPart.style.color = `hsl(${newHue}, 60%, 50%)`;
  modPart.style.textShadow = `0px 0px 4px hsla(${newHue}, 60%, 70%, .9)`;
  modPart.dataset.hue = newHue;  
}
resetTitleColors = function() {
  workNameInput.style.color = `#cc9933`;
  larPart.style.color = ``;
  larPart.style.textShadow = ``;
  uPart.style.color = ``;
  uPart.style.textShadow = ``;
  modPart.style.color = ``;
  modPart.style.textShadow = ``;
}

function updateZIndex() {
  modules.forEach((mod, index) => {
    mod.zIndex = index;
    mod.div.style.zIndex = mod.zIndex;
  });  
}

function createAudioTimedLoop(audioCtx, callback, interval) {
  let nextTime = audioCtx.currentTime;
  let isRunning = false;
  function loop() {
    if (!isRunning) return;
    while (nextTime < audioCtx.currentTime + 0.1) {
      callback(nextTime);
      nextTime += interval;
    }
    requestAnimationFrame(loop);
  }
  return {
      start() {
          if (audioCtx.state === 'suspended') audioCtx.resume();
          isRunning = true;
          nextTime = audioCtx.currentTime;
          loop();
      },
      stop() {
          isRunning = false;
      }
  };
}

function formatDisplayNumber(value) {
  return Math.abs(value) <= 1 ? value.toFixed(2) : Math.abs(value) < 1000 ? value.toFixed(1) : Math.round(value);
}
}

{  // util funcs
function mod(n, m) {  return ((n % m) + m) % m;  }

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function rectRectOverlap(rect1, rect2, padding = 0) {
  const left1 = rect1.left - padding;
  const right1 = rect1.right + padding;
  const top1 = rect1.top - padding;
  const bottom1 = rect1.bottom + padding;

  const left2 = rect2.left - padding;
  const right2 = rect2.right + padding;
  const top2 = rect2.top - padding;
  const bottom2 = rect2.bottom + padding;

  return left1 < right2 && right1 > left2 && top1 < bottom2 && bottom1 > top2;
}

}

function init(){    
  createModuleButtons();
  initializeWorkControls();
  loadWorkFromUrl(); // Check for URL work first
  setTimeout(() => {
    loadSettings();
  },100); 

  const nonInteractiveKeys = ['Control', 'Shift', 'Alt', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock','OS', 'ContextMenu', 'Pause', 'Break', 'PrintScreen'];

  
  window.startAudio = (e) => {
    console.log(e.key);
    if (nonInteractiveKeys.includes(e.key)) {  return;  }
    for(let i=0;i<4;i++){  setRandomTitleColors();  }    
    e.stopPropagation();
    startButton.dispatchEvent(new Event('mousedown', { bubbles: true, cancelable: true }));
    
    document.removeEventListener('mousedown', startAudio);
    document.removeEventListener('keydown', startAudio);
    document.removeEventListener('touchstart', startAudio);
  };
  resetTitleColors();
  
  document.addEventListener('mousedown', startAudio);
  document.addEventListener('keydown', startAudio);
  document.removeEventListener('touchstart', startAudio);  
}  init();

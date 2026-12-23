/*
  js/router.js

  RouterModule.
*/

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

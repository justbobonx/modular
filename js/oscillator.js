/*
  js/oscillator.js

  OscillatorModule.
*/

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

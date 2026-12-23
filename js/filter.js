/*
  js/filter.js

  FilterModule.
*/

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

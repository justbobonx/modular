/*
  js/gain.js

  GainModule.
*/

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

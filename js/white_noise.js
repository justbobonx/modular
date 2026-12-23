/*
  js/white_noise.js

  WhiteNoiseModule.
*/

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

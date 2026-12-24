/*
  js/oscillator.js

  OscillatorModule.
*/

// frequency range presets for the range pulldown (slider position curve -> Hz)
const oscFreqRanges = {
  full:  { label: 'Full',  rangeArray: [0, 0.3, 0.4, 0.7, 1],        valueArray: [0.01, 1, 50, 200, 5000] },
  ulfo:  { label: 'ULFO',  rangeArray: [0, 0.25, 0.5, 0.75, 1],      valueArray: [0.001, 0.01, 0.1, 1, 5] },
  lfo:   { label: 'LFO',   rangeArray: [0, 0.25, 0.5, 0.75, 1],      valueArray: [0.01, 0.2, 1, 5, 20] },
  bass:  { label: 'Bass',  rangeArray: [0, 0.25, 0.5, 0.75, 1],      valueArray: [20, 55, 110, 220, 500] },
  audio: { label: 'Audio', rangeArray: [0, 0.25, 0.5, 0.75, 1],      valueArray: [100, 220, 440, 1000, 5000] }
};

class OscillatorModule extends BaseModule {
  constructor(id, posX, posY, hue, sat, savedData = {}) {
    super(id, 'oscillator', posX, posY, hue, sat, savedData);
    this.type = savedData?.type || 'sine';
    this.frequency = savedData?.frequency !== undefined ? parseFloat(savedData.frequency) : 440;
    this.level = savedData?.level !== undefined ? parseFloat(savedData.level) : 1;
    this.detune = savedData?.detune !== undefined ? parseFloat(savedData.detune) : 0;
    this.freqRange = oscFreqRanges[savedData?.freqRange] ? savedData.freqRange : 'full';  // older saves have no freqRange
    this.freqRangeArray = [];
    this.freqValueArray = [];
    this.applyFreqRangeArrays();
    this.frequency = this.clampFrequency(this.frequency);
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

    // frequency range pulldown, sits right next to the waveform pulldown
    this.pFreqRange = this.createSelect({
      id: 'freqRange',
      options: Object.keys(oscFreqRanges).map(k => ({ value: k, label: oscFreqRanges[k].label })),
      container: controlsContainer,
      selectedValue: this.freqRange
    });
    this.pFreqRange.select.classList.add('osc-freq-range');
    this.pFreqRange.select.title = 'Frequency range';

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

    this.pFreqRange.select.addEventListener('change', () => {
      this.setFreqRange(this.pFreqRange.select.value);
    });
    this.pFreqRange.select.addEventListener('keydown', (e) => e.stopPropagation());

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

  // copy the selected range's curve into the existing arrays (same objects, so the
  // slider listeners that captured them pick up the new curve)
  applyFreqRangeArrays() {
    const preset = oscFreqRanges[this.freqRange] || oscFreqRanges.full;
    this.freqRangeArray.length = 0;
    this.freqRangeArray.push(...preset.rangeArray);
    this.freqValueArray.length = 0;
    this.freqValueArray.push(...preset.valueArray);
  }

  clampFrequency(value) {
    if (!Number.isFinite(value)) {  value = 440;  }
    const minValue = Math.min(...this.freqValueArray);
    const maxValue = Math.max(...this.freqValueArray);
    return Math.max(minValue, Math.min(maxValue, value));
  }

  // switch frequency range: keep the frequency if it fits, otherwise clamp it
  setFreqRange(rangeKey, save = true) {
    this.freqRange = oscFreqRanges[rangeKey] ? rangeKey : 'full';
    this.pFreqRange.select.value = this.freqRange;
    this.applyFreqRangeArrays();
    this.frequency = this.clampFrequency(this.frequency);
    this.pFreq.slider.value = this.valueToSlider(this.frequency, this.freqRangeArray, this.freqValueArray);
    this.pFreq.valueInput.value = formatDisplayNumber(this.frequency);
    const paramNode = this.parameterNodes.get(`${this.id}:frequency`);
    if (paramNode?.constantNode && audioCtx) {
      paramNode.constantNode.offset.setValueAtTime(this.frequency, audioCtx.currentTime);
    }
    if (save) {  saveSettings();  }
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
      freqRange: this.freqRange,
      detune: this.detune,
      level: this.level
    };
  }
}

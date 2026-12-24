/*
  js/cv.js

  CVModule: a tiny constant (DC) CV source.
  One scale pulldown, one + / -+ polarity toggle, one slider, one output.
*/

// scale presets: max value and slider step
const cvScales = [
  { scale: 1, step: 0.01 },     // gain, mix, gate, sustain, bipolar modulation
  { scale: 10, step: 0.1 },     // Q, router CV select 1-4, multipliers
  { scale: 100, step: 1 },      // fine detune / offset / Hz
  { scale: 1200, step: 1 },     // +/- 1 octave in cents, wide Hz
  { scale: 2400, step: 1 }      // +/- 2 octaves in cents, filter / oscillator frequency sweep
];

// older CV modules saved a 'range' like '0..1' or '-1200..1200'
const cvLegacyRanges = {
  '0..1': { scale: 1, bipolar: false },
  '-1..1': { scale: 1, bipolar: true },
  '0..10': { scale: 10, bipolar: false },
  '-100..100': { scale: 100, bipolar: true },
  '-1200..1200': { scale: 1200, bipolar: true },
  '0..2000': { scale: 2400, bipolar: false }
};

class CVModule extends BaseModule {
  constructor(id, posX, posY, hue, sat, savedData = {}) {
    super(id, 'cv', posX, posY, hue, sat, savedData);
    const legacy = savedData?.scale === undefined && savedData?.range !== undefined ? cvLegacyRanges[savedData.range] : null;
    let savedScale = savedData?.scale !== undefined ? parseFloat(savedData.scale) : (legacy ? legacy.scale : 1);
    if (savedScale === 2000) {  savedScale = 2400;  }  // old 2000 scale is now 2400
    this.scale = cvScales.some(s => s.scale === savedScale) ? savedScale : 1;
    if (savedData?.bipolar !== undefined) {
      this.bipolar = savedData.bipolar === true || savedData.bipolar === 'true';
    } else {
      this.bipolar = legacy ? legacy.bipolar : false;
    }
    const savedValue = savedData?.value !== undefined ? parseFloat(savedData.value) : 0;
    this.value = this.clampToRange(Number.isFinite(savedValue) ? savedValue : 0);
    this.createUI();
    this.setupEventListeners();
  }

  getScaleInfo() {
    return cvScales.find(s => s.scale === this.scale) || cvScales[0];
  }

  getMin() {
    return this.bipolar ? -this.scale : 0;
  }

  clampToRange(value) {
    const s = this.getScaleInfo();
    const min = this.getMin();
    value = Math.max(min, Math.min(this.scale, value));
    // snap to the slider step (relative to min) to avoid float dust
    const snapped = min + Math.round((value - min) / s.step) * s.step;
    return Number(Math.max(min, Math.min(this.scale, snapped)).toFixed(4));
  }

  createUI() {
    this.createModuleGui('CV');
    this.div.classList.add('cv-module');

    // top control row: scale pulldown + polarity toggle
    const controlsContainer = document.createElement('div');
    controlsContainer.className = 'slider-container cv-controls-container';

    this.scaleSelect = document.createElement('select');
    this.scaleSelect.className = 'cv-scale';
    cvScales.forEach(s => {
      const option = document.createElement('option');
      option.value = String(s.scale);
      option.textContent = String(s.scale);
      option.selected = s.scale === this.scale;
      this.scaleSelect.appendChild(option);
    });
    controlsContainer.appendChild(this.scaleSelect);

    this.polarityButton = document.createElement('button');
    this.polarityButton.className = 'router-mode-toggle cv-polarity';
    this.updatePolarityButton();
    controlsContainer.appendChild(this.polarityButton);
    this.div.appendChild(controlsContainer);

    // slider + value readout (no sum/mod drop circles, keeps it compact)
    const sliderContainer = document.createElement('div');
    sliderContainer.className = 'slider-container cv-slider-container';

    this.slider = document.createElement('input');
    this.slider.type = 'range';
    sliderContainer.appendChild(this.slider);

    this.valueInput = document.createElement('input');
    this.valueInput.type = 'text';
    sliderContainer.appendChild(this.valueInput);
    this.div.appendChild(sliderContainer);

    this.applyRangeToSlider();

    this.createOutputCircles([{ id: `${this.id}:audio`, label: 'A' }]);
  }

  updatePolarityButton() {
    this.polarityButton.textContent = this.bipolar ? '-/+' : '+';
    this.polarityButton.title = this.bipolar ? 'Bipolar: -scale to +scale' : 'Unipolar: 0 to scale';
    this.polarityButton.classList.toggle('bipolar', this.bipolar);
  }

  applyRangeToSlider() {
    const s = this.getScaleInfo();
    this.slider.min = this.getMin();
    this.slider.max = this.scale;
    this.slider.step = s.step;
    this.slider.value = this.value;
    this.valueInput.value = formatDisplayNumber(this.value);
    this.scaleSelect.value = String(this.scale);
    this.updatePolarityButton();
  }

  // push a new value to the slider, readout, audio node and storage
  setValue(value, save = true) {
    this.value = this.clampToRange(value);
    this.slider.value = this.value;
    this.valueInput.value = formatDisplayNumber(this.value);
    this.updateAudio();
    if (save) {  saveSettings();  }
  }

  updateAudio() {
    if (this.node && audioCtx) {
      this.node.offset.setTargetAtTime(this.value, audioCtx.currentTime, smallAudioTime || 0);
    }
  }

  initializeAudio(audioCtx) {
    this.node = audioCtx.createConstantSource();
    this.node.offset.value = this.value;
    this.node.start();

    this.inputs = [];
    this.outputs = [
      { id: `${this.id}:audio`, node: this.node }
    ];
    super.initializeAudio(audioCtx);
  }

  setupEventListeners() {
    super.setupEventListeners();

    this.scaleSelect.addEventListener('change', () => {
      const scale = parseFloat(this.scaleSelect.value);
      this.scale = cvScales.some(s => s.scale === scale) ? scale : 1;
      this.value = this.clampToRange(this.value);
      this.applyRangeToSlider();
      this.updateAudio();
      saveSettings();
    });
    this.scaleSelect.addEventListener('keydown', (e) => e.stopPropagation());

    this.polarityButton.onmousedown = (e) => {  e.stopPropagation();  };
    this.polarityButton.addEventListener('click', () => {
      this.bipolar = !this.bipolar;
      this.value = this.clampToRange(this.value);  // -/+ -> + clamps negatives to 0
      this.applyRangeToSlider();
      this.updateAudio();
      saveSettings();
    });

    this.slider.addEventListener('input', () => {
      this.setValue(parseFloat(this.slider.value));
    });

    this.slider.addEventListener('wheel', (e) => {
      e.preventDefault();
      const s = this.getScaleInfo();
      const direction = e.deltaY < 0 ? 1 : -1;
      const step = e.shiftKey ? s.step * 10 : s.step;
      this.setValue(this.value + direction * step);
    });

    const handleValueInput = () => {
      let v = parseFloat(this.valueInput.value);
      if (isNaN(v)) {
        this.valueInput.value = formatDisplayNumber(this.value);
        return;
      }
      this.setValue(v);
    };
    this.valueInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        this.valueInput.blur();
      }
    });
    this.valueInput.addEventListener('blur', handleValueInput);
  }

  destroyAudio() {
    if (this.node) {
      try {  this.node.stop();  } catch (e) {}
      this.node.disconnect();
      this.node = null;
    }
    super.destroyAudio();
  }

  serialize() {
    return {
      ...super.serialize(),
      scale: this.scale,
      bipolar: this.bipolar,
      value: this.value
    };
  }
}

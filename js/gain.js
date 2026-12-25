/*
  js/gain.js

  GainModule.
*/

// gain range presets for the range pulldown (slider position curve -> gain)
const gainRanges = {
  'default':     { label: 'Default',      rangeArray: [0, .1, 0.5, .8, 1],   valueArray: [-1, 0, 1, 100, 500] },
  '-100..100':   { label: '-100..100',    rangeArray: [0, 1], valueArray: [-100, 100] },
  '0..1000':    { label: '0..1000',     rangeArray: [0, 1], valueArray: [0, 1000] },
  '-1000..1000': { label: '-1000..1000',  rangeArray: [0, 1], valueArray: [-1000, 1000] }
};

class GainModule extends BaseModule {
  constructor(id, posX, posY, hue, sat, savedData = {}) {
    super(id, 'gain', posX, posY, hue, sat, savedData);
    this.gain = savedData?.gain !== undefined ? parseFloat(savedData.gain) : 1;
    this.dcInput = !!savedData?.dcInput;  // +1 IN: hidden constant 1 into the audio input (off by default)
    this.dcSource = null;
    this.gainRange = gainRanges[savedData?.gainRange] ? savedData.gainRange : 'default';  // older saves have no gainRange
    this.gainRangeArray = [];
    this.gainValueArray = [];
    this.applyGainRangeArrays();
    this.gain = this.clampGain(this.gain);
    this.createUI();
    this.setupEventListeners();
    this.updateDcInputState();
  }

  createUI() {
    this.createModuleGui('Gain');

    this.addAudioInput();

    // controls row: gain range pulldown + +1 IN toggle (styled like the Keyboard MIDI button)
    const controlsContainer = document.createElement('div');
    controlsContainer.className = 'rando-controls-container gain-controls-container';
    this.div.appendChild(controlsContainer);

    this.pGainRange = this.createSelect({
      id: 'gainRange',
      options: Object.keys(gainRanges).map(k => ({ value: k, label: gainRanges[k].label })),
      container: controlsContainer,
      selectedValue: this.gainRange
    });
    this.pGainRange.select.classList.add('gain-range');
    this.pGainRange.select.title = 'Gain range';

    this.dcButton = document.createElement('button');
    this.dcButton.className = 'midi-toggle dc-toggle';
    this.dcButton.textContent = '+1 IN';
    controlsContainer.appendChild(this.dcButton);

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
    // hidden constant 1 feeding the Gain input while +1 IN is on and nothing is patched in
    this.dcSource = audioCtx.createConstantSource();
    this.dcSource.offset.value = 0;
    this.dcSource.connect(this.node);
    this.dcSource.start();

    super.initializeAudio(audioCtx);
    this.updateDcInputState();
  }

  // true when any unmuted cable targets this Gain's audio input
  hasAudioInput() {
    const dest = `${this.id}:audio:sum`;
    for (const [sourceId, destinations] of connections.entries()) {
      if (destinations.includes(dest) && !mutes.includes(`${sourceId}:out`) && !mutes.includes(dest)) {
        return true;
      }
    }
    return false;
  }

  // keep the +1 IN button and the hidden constant in sync with the toggle and patched inputs
  updateDcInputState() {
    const hasInput = this.hasAudioInput();
    if (this.dcButton) {
      this.dcButton.disabled = hasInput;
      this.dcButton.classList.toggle('available', this.dcInput && !hasInput);
      this.dcButton.classList.toggle('unavailable', hasInput);
      this.dcButton.title = hasInput ? '+1 IN (disabled while an input is patched)'
        : (this.dcInput ? '+1 IN on: constant 1 into the input' : '+1 IN off');
    }
    if (this.dcSource && audioCtx) {
      this.dcSource.offset.value = this.dcInput && !hasInput ? 1 : 0;
    }
  }

  // called whenever connections are added, removed, muted, unmuted or loaded
  updateUI() {
    super.updateUI();
    this.updateDcInputState();
  }

  destroyAudio() {
    if (this.dcSource) {
      this.dcSource.stop();
      this.dcSource.disconnect();
      this.dcSource = null;
    }
    super.destroyAudio();
  }

  setupEventListeners() {
    super.setupEventListeners();
    this.pGainRange.select.addEventListener('change', () => {
      this.setGainRange(this.pGainRange.select.value);
    });
    this.pGainRange.select.addEventListener('keydown', (e) => e.stopPropagation());

    this.dcButton.addEventListener('click', () => {
      if (this.dcButton.disabled) {  return;  }
      this.dcInput = !this.dcInput;
      this.updateDcInputState();
      saveSettings();
    });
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

  // copy the selected range's curve into the existing arrays (same objects, so the
  // slider listeners that captured them pick up the new curve)
  applyGainRangeArrays() {
    const preset = gainRanges[this.gainRange] || gainRanges['default'];
    this.gainRangeArray.length = 0;
    this.gainRangeArray.push(...preset.rangeArray);
    this.gainValueArray.length = 0;
    this.gainValueArray.push(...preset.valueArray);
  }

  clampGain(value) {
    if (!Number.isFinite(value)) {  value = 1;  }
    const minValue = Math.min(...this.gainValueArray);
    const maxValue = Math.max(...this.gainValueArray);
    return Math.max(minValue, Math.min(maxValue, value));
  }

  // switch gain range: keep the gain if it fits, otherwise clamp it
  setGainRange(rangeKey, save = true) {
    this.gainRange = gainRanges[rangeKey] ? rangeKey : 'default';
    this.pGainRange.select.value = this.gainRange;
    this.applyGainRangeArrays();
    this.gain = this.clampGain(this.gain);
    this.pGain.slider.value = this.valueToSlider(this.gain, this.gainRangeArray, this.gainValueArray);
    this.pGain.valueInput.value = formatDisplayNumber(this.gain);
    const paramNode = this.parameterNodes.get(`${this.id}:gain`);
    if (paramNode?.constantNode && audioCtx) {
      paramNode.constantNode.offset.setValueAtTime(this.gain, audioCtx.currentTime);
    }
    if (save) {  saveSettings();  }
  }

  serialize() {
    return {
      ...super.serialize(),
      gain: this.gain,
      gainRange: this.gainRange,
      dcInput: this.dcInput
    };
  }
}

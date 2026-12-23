/*
  js/distortion.js

  DistortionModule.
*/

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

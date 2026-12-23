/*
  js/visualizer.js

  VisualizerModule.
*/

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

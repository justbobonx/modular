/*
  js/sequencer.js

  SequencerModule.
*/

class SequencerModule extends BaseModule {
  constructor(id, posX, posY, hue, sat, savedData = {}) {
    super(id, 'sequencer', posX, posY, hue, sat, savedData);
    
    this.tempo = savedData?.tempo !== undefined ? parseFloat(savedData.tempo) : 120;
    this.scale = savedData?.scale || 'major';
    this.gatet = savedData?.gatet !== undefined ? parseFloat(savedData.gatet) : .5;
    this.glide = savedData?.glide !== undefined ? parseFloat(savedData.glide) : 0;
    this.measuresPerSeq = savedData?.measuresPerSeq !== undefined ? parseInt(savedData.measuresPerSeq) : 4;
    this.beatsPerMeasure = savedData?.beatsPerMeasure !== undefined ? parseInt(savedData.beatsPerMeasure) : 4;    
    this.octaveStart = savedData?.octaveStart !== undefined ? parseInt(savedData.octaveStart) : 0;
    this.octaveEnd = savedData?.octaveEnd !== undefined ? parseInt(savedData.octaveEnd) : 1;
    this.gateValue = 0;
    this.tempoRangeArray = [0, 0.5, 1];
    this.tempoValueArray = [1, 120, 400];
    this.gatetRangeArray = [0, 1];
    this.gatetValueArray = [0, 1];
    this.glideRangeArray = [0, 1];
    this.glideValueArray = [0, 1];
    this.currentStep = -1;
    this.nextStepTime = 0;
    this.isRunning = false;
    this.updateFrame = null;    
    this.octaveOutputNodes = new Map();
    this.octaveGateNodes = new Map();    
    
    this.scales = [
      { value: 'major', label: 'Major', notes: [0, 2, 4, 5, 7, 9, 11, 12] },
      { value: 'minor', label: 'Minor', notes: [0, 2, 3, 5, 7, 8, 10, 12] },
      { value: 'major7th', label: 'Maj 7th', notes: [0, 4, 7, 11, 12, 16, 19, 23] },
      { value: 'minor7th', label: 'Min 7th', notes: [0, 3, 7, 10, 12, 15, 19, 22] },
      { value: 'majorPentatonic', label: 'Mj Pent', notes: [0, 4, 7, 12,] },
      { value: 'minorPentatonic', label: 'Mn Pent', notes: [0, 3, 7, 12] },
      { value: 'gate01', label: 'Gate 0/1', notes: [0, .01] },
      { value: 'level3', label: 'L 0-1 /2 ', notes: [0, .005, .01] },
      { value: 'level5', label: 'L 0-1 /4', notes: [0, .0025, .005, .0075, .01] },
      { value: 'level8', label: 'L 0-1 /10', notes: [0, .001, .002, .003, .004, .005, .006, .007, .008, .009, .01] }
    ];
    this.getScaleNotes();
    
    this.sequenceLength = this.measuresPerSeq * this.beatsPerMeasure;
    this.sequenceHeight = (this.octaveEnd - this.octaveStart) * this.notesOctLen + 1;
    
    this.grid = savedData?.grid ? savedData.grid
      : Array(this.sequenceHeight).fill().map(() => Array(this.sequenceLength).fill(0));
    this.activeNote = savedData?.activeNote || null;
    
    this.createUI();
    this.setupEventListeners();
  }

  createUI() {
    this.createModuleGui('Seq');

    this.addAudioInput();
    
    const controlsContainer = document.createElement('div');
    controlsContainer.className = 'rando-controls-container';
    this.div.appendChild(controlsContainer);
    
    this.playButton = document.createElement('button');
    this.playButton.style.width = '24px';    
    this.playButton.className = 'play-toggle';
    controlsContainer.appendChild(this.playButton);
      
    this.pScale = this.createSelect({
      id: 'scale',
      options: this.scales,
      selectedValue: this.scale,
      container: controlsContainer
    });    
    
    this.bpmInput = this.createText({
      id: `${this.id}:beatsPerMeasure`,
      value: this.beatsPerMeasure,
      width: '16px',
      container: controlsContainer,
    }).input;
    
    let label = document.createElement('span');
    label.style.width = '4px';
    label.style.marginLeft= '-4px';
    label.style.marginRight = '-3px';
    label.textContent = "x";
    controlsContainer.appendChild(label);
    
    this.sequenceLengthInput = this.createText({
      id: `${this.id}:measuresPerSeq`,
      value: this.measuresPerSeq,
      width: '16px',
      container: controlsContainer,
    }).input;
    
    label = document.createElement('span');
    label.style.width = '4px';
    label.style.marginLeft= '3px';
    label.style.marginRight = '-3px';
    label.textContent = "↑";
    controlsContainer.appendChild(label);
    
    this.octaveStartInput = this.createText({
      id: `${this.id}:octaveStart`,
      value: this.octaveStart,
      width: '16px',
      container: controlsContainer,
    }).input;
    
    label = document.createElement('span');
    label.style.width = '4px';
    label.style.marginRight = '-3px';
    label.textContent = "↓";
    controlsContainer.appendChild(label);
    
    this.octaveEndInput = this.createText({
      id: `${this.id}:octaveEnd`,
      value: this.octaveEnd,
      width: '16px',
      container: controlsContainer,
    }).input;

    this.div.appendChild(controlsContainer);

    this.pTempo = this.createSlider({
      id: `${this.id}:tempo`,
      rangeArray: this.tempoRangeArray,
      valueArray: this.tempoValueArray,
      value: this.tempo,
      unit: 'BPM',
      hasDropCircle: true,
      paramName: 'tempo'
    });

    this.pGatet = this.createSlider({
      id: `${this.id}:gatet`,
      rangeArray: this.gatetRangeArray,
      valueArray: this.gatetValueArray,
      value: this.gatet,
      unit: '%',
      hasDropCircle: true,
      paramName: 'gatet'
    });

    this.pGlide = this.createSlider({
      id: `${this.id}:glide`,
      rangeArray: this.glideRangeArray,
      valueArray: this.glideValueArray,
      value: this.glide,
      unit: '',
      hasDropCircle: true,
      paramName: 'glide'
    });
    
    // Create grid container and octave outputs container
    this.gridAndOutputsContainer = document.createElement('div');
    this.gridAndOutputsContainer.className = 'sequencer-grid-and-outputs';
    this.div.appendChild(this.gridAndOutputsContainer);

    this.rebuildGrid();
    
    this.setPlayPause( false, 'reset');

    this.createOutputCircles([
      { id: `${this.id}:frequency`, label: 'T' },
      { id: `${this.id}:gate`, label: 'G' }
    ]);        
  }
  
  initializeAudio(audioCtx) {
    this.detuneNode = audioCtx.createConstantSource();
    this.detuneNode.offset.value = this.activeNote || 0;
    this.detuneNode.start();
    this.gateNode = audioCtx.createConstantSource();
    this.gateNode.offset.value = 0;
    this.gateNode.start();    
    
    this.gateInputNode = audioCtx.createAnalyser();
    this.gateInputNode.fftSize = 32;  
    this.lastInputGate = 0;
    this.inputData = new Float32Array(32);

    // tempo/gatet/glide are not AudioParams, so read their modulated
    // parameterNodes output with analysers (like the gate input)
    this.tempoInputNode = audioCtx.createAnalyser();
    this.tempoInputNode.fftSize = 32;
    this.gatetInputNode = audioCtx.createAnalyser();
    this.gatetInputNode.fftSize = 32;
    this.glideInputNode = audioCtx.createAnalyser();
    this.glideInputNode.fftSize = 32;
    this.paramData = new Float32Array(32);
    this.effectiveTempo = this.tempo;
    this.effectiveGatet = this.gatet;
    this.effectiveGlide = this.glide;

    this.octaveOutputNodes.clear();
    this.octaveGateNodes.clear();
    const numOctaves = this.octaveEnd - this.octaveStart;
    for (let octave = 0; octave < numOctaves; octave++) {
      const freqNode = audioCtx.createConstantSource();
      freqNode.offset.value = 0;
      freqNode.start();
      this.octaveOutputNodes.set(octave, freqNode);
      
      const gateNode = audioCtx.createConstantSource();
      gateNode.offset.value = 0;
      gateNode.start();
      this.octaveGateNodes.set(octave, gateNode);
    }    

    this.inputs = [
      { id: `${this.id}:audio`, nodeOrParam: this.gateInputNode },
      { id: `${this.id}:tempo`, nodeOrParam: this.tempoInputNode },
      { id: `${this.id}:gatet`, nodeOrParam: this.gatetInputNode },
      { id: `${this.id}:glide`, nodeOrParam: this.glideInputNode }
    ];
    this.outputs = [
      { id: `${this.id}:frequency`, node: this.detuneNode },
      { id: `${this.id}:gate`, node: this.gateNode },
      ...Array.from({ length: numOctaves }, (_, i) => ({
        id: `${this.id}:octave${i}`,
        node: this.octaveOutputNodes.get(i)
      })),
      ...Array.from({ length: numOctaves }, (_, i) => ({
        id: `${this.id}:gate${i}`,
        node: this.octaveGateNodes.get(i)
      }))
    ];
    super.initializeAudio(audioCtx);
    
    this.updateFrame = requestAnimationFrame(() => this.updateSequence());
  }

  getScaleNotes() {
    const scaleObj = this.scales.find(scale => scale.value === this.scale);
    const intervals = scaleObj ? scaleObj.notes : this.scales[0].notes;
    
    this.notesOctLen = intervals.length-1;    
    const octaveNote = intervals[this.notesOctLen];
    
    this.notes=[];
    for (let octave = this.octaveStart; octave < this.octaveEnd; octave++) {
        //only add final ocatve on last one
        const currentIntervals = (octave === this.octaveEnd-1) ? intervals
          : intervals.slice(0, this.notesOctLen);

        currentIntervals.forEach(interval => {
            const cents = (octave * octaveNote + interval) * 100;
            this.notes.push(cents);
        });
    }

    // Reverse to match bottom up grid
    this.notes = this.notes.reverse();    
  }

  setPlayPause( state='toggle', reset=false) {
    
    this.isRunning = state=='toggle' ? !this.isRunning : state;
    
    //can stop but not start if no audio
    this.isRunning = this.isRunning && !!audioCtx && audioCtx.state == 'running';
    
    this.playButton.innerHTML = this.isRunning ? '<i class="material-icons">play_arrow</i>' : '<i class="material-icons">pause</i>';
    this.playButton.classList.toggle('active', this.isRunning);
    
    // reset sequencer to start from step 0
    if ( reset ) {
        this.currentStep = 0;
    }    
        
    if ( this.isRunning  ) {  //if starting
      // back a step to start from current step
      this.currentStep = (this.currentStep-1) % this.sequenceLength;
    }

    if (this.isRunning) {
      this.startSequence();
    } else {
      this.stopSequence();
    }
  }
  
  startSequence() {
    this.nextStepTime = audioCtx.currentTime;
    this.updateGridUI();
  }

  updateSequence() {
    this.updateFrame = requestAnimationFrame(() => this.updateSequence());
    
    if (!audioCtx) return;
    
    if (audioCtx.state !== 'running' && this.isRunning ) {
      this.setPlayPause(false);
      return;
    }
    
    //listen for input toggles (always)
    this.gateInputNode.getFloatTimeDomainData(this.inputData);      
    const inputGate = this.inputData[31] || 0;
    if (this.lastInputGate<.95 && inputGate >= 0.95 && !this.isRunning) {
      this.setPlayPause( true, 'reset');
    } else
    if (this.lastInputGate>.05 && inputGate <= 0.05 && this.isRunning) {
      this.setPlayPause( false);
    }
    this.lastInputGate = inputGate;

    this.updateEffectiveParams();

    //no more if not running
    if( !this.isRunning ){ return; }

    const currentTime = audioCtx.currentTime;
    const stepDuration = 60000 / this.effectiveTempo / this.beatsPerMeasure / 1000;

    // Advance step if current time exceeds next step time
    if (currentTime >= this.nextStepTime) {
      this.currentStep = (this.currentStep + 1) % this.sequenceLength;
      this.nextStepTime += stepDuration;
      this.updateGridUI();
    }

    this.updateOutputs();    
  }

  stopSequence() {
    // Do not reset startTime to preserve timing for pause/resume
    this.gateValue = 0;
    if (this.gateNode && audioCtx) {
      this.gateNode.offset.cancelScheduledValues( audioCtx.currentTime ); 
      this.gateNode.offset.linearRampToValueAtTime(0, audioCtx.currentTime+smallAudioTime );
    }
    this.octaveGateNodes.forEach(node => {
      node.offset.cancelScheduledValues(audioCtx.currentTime);
      node.offset.linearRampToValueAtTime(0, audioCtx.currentTime + smallAudioTime);
    });
    this.updateGridUI();
  }

  updateOutputs() {
    if (!this.detuneNode || !this.gateNode || !audioCtx) return;
    let activeNote = null;
    let gateOn = this.isRunning;
    let isTieNote = false;
    
    const octaveActiveNotes = new Map();
    const octaveGates = new Map();

    if (this.isRunning) {
      // Find active regular or tie note in current step
      for (let row = 0; row < this.sequenceHeight; row++) {
        if (this.grid[row][this.currentStep] === 1 || this.grid[row][this.currentStep] === 2) {
          gateOn = true;
          if (activeNote === null || row < activeNote.row) {
            activeNote = { row, cents: this.notes[row] };
            isTieNote = this.grid[row][this.currentStep] === 2;
          }          
          // top row is the octave note of the highest octave, clamp it into that octave
          const octaveIndex = Math.min(
            Math.floor((this.sequenceHeight - 1 - row) / this.notesOctLen),
            this.octaveEnd - this.octaveStart - 1
          );
          if (!octaveActiveNotes.has(octaveIndex) || row < octaveActiveNotes.get(octaveIndex).row) {
            octaveActiveNotes.set(octaveIndex, { row, cents: this.notes[row] });
            octaveGates.set(octaveIndex, true);
          }
        }
      }
    }

    const currentTime = audioCtx.currentTime;
    const stepDuration = 60000 / this.effectiveTempo / this.beatsPerMeasure / 1000;
    const gatePercentage = this.effectiveGatet;
    const gateDuration = gatePercentage * stepDuration;

    // Calculate the start time of the current step
    const currentStepStartTime = this.nextStepTime - stepDuration;
    const timeSinceStep = currentTime - currentStepStartTime;

    // Check if any tie note exists in the next step to sustain the gate
    let isSustainedByTie = false;
    if (activeNote) {
      let nextStep = (this.currentStep + 1) % this.sequenceLength;
      if (this.grid.some(row => row[nextStep] === 2)) {
        isSustainedByTie = true;
      }
    }

    // Gate is active if there's a note and either sustained by tie or within gate duration
    const isGateActive = gateOn && activeNote && (
      isSustainedByTie ||
      gatePercentage >= 1 ||
      timeSinceStep <= gateDuration
    );
    
    // Toggle note-on class on playButton
    this.playButton.classList.toggle('note-on', isGateActive);

    if (activeNote) {
      const targetCents = activeNote.cents;
      if (isTieNote && this.effectiveGlide > 0 && this.activeNote !== null) {
        const glideDuration = gateDuration * this.effectiveGlide;
        const startCents = this.activeNote;
        const centsDiff = targetCents - startCents;
        const glideStartTime = currentStepStartTime;
        const glideEndTime = glideStartTime + glideDuration;
        const elapsed = currentTime - glideStartTime;
        let t = Math.min(elapsed / glideDuration, 1); // Progress from 0 to 1
        t = 1 - (1 - t)**1.5; // curve it a little

        // Linear interpolation for current cents
        const currentCents = startCents + t * centsDiff;
        this.detuneNode.offset.setValueAtTime(currentCents, currentTime);
        this.activeNote = currentCents;
      } else {
        // No glide for normal notes or if glide is 0
        this.detuneNode.offset.setValueAtTime(targetCents, currentTime);
        this.activeNote = targetCents;
      }
    } else {
      this.activeNote = null;
    }

    this.gateValue = isGateActive ? 1 : 0;
    this.gateNode.offset.setTargetAtTime(this.gateValue, currentTime, smallAudioTime);
    
    // Update octave output and gate nodes
    this.octaveOutputNodes.forEach((detuneNode, octaveIndex) => {
      const activeOctaveNote = octaveActiveNotes.get(octaveIndex);
      if (activeOctaveNote && isGateActive) {
        detuneNode.offset.setValueAtTime(activeOctaveNote.cents, currentTime);
      }
    });
    
    this.octaveGateNodes.forEach((gateNode, octaveIndex) => {
      const gateActive = octaveGates.get(octaveIndex) && isGateActive;
      gateNode.offset.setTargetAtTime(gateActive ? 1 : 0, currentTime, smallAudioTime);
    });
  }

  updateGridUI() {
    this.gridElements.forEach((row, rowIdx) => {
      row.forEach((square, colIdx) => {
        square.classList.toggle('current', colIdx === this.currentStep);
        square.classList.toggle('note', this.grid[rowIdx][colIdx] === 1);
        square.classList.toggle('tie', this.grid[rowIdx][colIdx] === 2);
      });
    });
  }

  readParamInput(analyserNode, fallback) {
    if (!analyserNode) {  return fallback;  }
    analyserNode.getFloatTimeDomainData(this.paramData);
    const value = this.paramData[31];
    return Number.isFinite(value) ? value : fallback;
  }

  // effective tempo/gatet/glide = (slider value + sum inputs) * mod inputs
  updateEffectiveParams() {
    if (!this.tempoInputNode) {  return;  }
    const tempo = Math.max(1, this.readParamInput(this.tempoInputNode, this.tempo));
    this.effectiveGatet = Math.max(0, this.readParamInput(this.gatetInputNode, this.gatet));
    this.effectiveGlide = Math.max(0, this.readParamInput(this.glideInputNode, this.glide));
    if (tempo !== this.effectiveTempo) {
      this.updatePerTempo(this.effectiveTempo, tempo);
      this.effectiveTempo = tempo;
    }
  }

  updatePerTempo(oldTempo = this.effectiveTempo, newTempo = this.tempo){
    if (!this.isRunning || !audioCtx || !oldTempo) {  return;  }

    const currentTime = audioCtx.currentTime;
    const oldStepDuration = 60000 / oldTempo / this.beatsPerMeasure / 1000;    
    
    const timeInStep = currentTime - (this.nextStepTime - oldStepDuration);
    const fractionalStep = timeInStep / oldStepDuration;

    const newStepDuration = 60000 / newTempo / this.beatsPerMeasure / 1000;

    this.nextStepTime = currentTime + (1 - fractionalStep) * newStepDuration;
  }
  
  setupEventListeners() {
    super.setupEventListeners();         

    this.div.querySelector('.sequencer-grid').addEventListener('contextmenu', e => e.preventDefault());

    this.playButton.addEventListener('click', () => {
      this.setPlayPause('toggle');
    });
    
    this.pScale.select.addEventListener('change', () => {
      this.updateParameter('scale', this.pScale.select.value, () => {
        this.rebuildGrid(); 
        if (this.isRunning) this.updateOutputs();        
      });
    });
    
    this.setupTextListener(
      this.bpmInput,
      'beatsPerMeasure',
      (value) => {
        return clamp( value, 1, 16 );
      },
      () => this.rebuildGrid()
    );

    this.setupTextListener(
      this.sequenceLengthInput,
      'measuresPerSeq',
      (value) => {
        return clamp( value, 1, 16 );
      },
      () => this.rebuildGrid()
    );  
    
    this.setupTextListener(
      this.octaveStartInput,
      'octaveStart',
      (value) => {
        this.oldStart = this.octaveStart;
        return clamp( value, -5, this.octaveEnd - 1 );
      },
      () => this.rebuildGrid(this.oldStart)
    );

    this.setupTextListener(
      this.octaveEndInput,
      'octaveEnd',
      (value) => {
        return clamp( value, this.octaveStart+1, 10 );
      },
      () => this.rebuildGrid()
    );

    this.documentListeners = this.documentListeners || [];
    this.onDocKeyDown = (e) => {
      if (e.repeat) return;
      // don't hijack keys while typing in an input/textarea
      if (isTypingTarget(e.target)) return;
      if (e.code === 'Space') {        
        e.preventDefault();        
        const newState = e.shiftKey ? false : 'toggle';
        const doReset = e.shiftKey ? true : false;        
        if (!audioCtx) {
          setTimeout(() => {
            this.setPlayPause(newState, doReset);
          }, 1);
        } else {
          this.setPlayPause(newState, doReset);
        }
      } else if (e.code === 'ArrowLeft') {        
        e.preventDefault();
        const doReset = true;
        this.setPlayPause(this.isRunning, doReset);
        this.updateGridUI();
        this.updateOutputs();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();      
        const stepDuration = 60000 / this.tempo / this.beatsPerMeasure / 1000;
        this.currentStep = (this.currentStep + 1) % this.sequenceLength;
        const stepsSinceStart = this.currentStep;
        const sequenceStartTime = this.nextStepTime - (stepDuration * (this.currentStep + 1));
      this.nextStepTime = sequenceStartTime + (stepsSinceStart * stepDuration);
        this.updateGridUI();
        this.updateOutputs();
      }
    };
    document.addEventListener('keydown', this.onDocKeyDown);
    this.documentListeners.push(['keydown', this.onDocKeyDown]);

    this.setupSliderListener(
      this.pTempo.slider,
      this.pTempo.valueInput,
      'tempo',
      'BPM',
      () => {},
      this.tempoRangeArray,
      this.tempoValueArray
    );

    this.setupSliderListener(
      this.pGatet.slider,
      this.pGatet.valueInput,
      'gatet',
      '%',
      () => this.updateOutputs(),
      this.gatetRangeArray,
      this.gatetValueArray
    );

    this.setupSliderListener(
      this.pGlide.slider,
      this.pGlide.valueInput,
      'glide',
      '',
      () => this.updateOutputs(),
      this.glideRangeArray,
      this.glideValueArray
    );
    
    this.setupGridListeners();
  }
  
  setupGridListeners() {
    this.gridDrawingType = null;

    this.gridElements.forEach((row, rowIdx) => {
      row.forEach((square, colIdx) => {
        square.addEventListener('mousedown', e => {
          e.preventDefault();
          if (e.button === 0) {
            if (e.shiftKey) {
              this.gridDrawingType = 2; // Tie note
            } else {
              this.gridDrawingType = 1; // Regular note
            }
          } else if (e.button === 2) {
            this.gridDrawingType = 0;
          }
          this.updateGridSquare( square, rowIdx, colIdx, this.gridDrawingType );
        });

        square.addEventListener('mouseenter', () => {
          if (this.gridDrawingType!==null) {
            this.updateGridSquare( square, rowIdx, colIdx, this.gridDrawingType );
          }
        });
      });
    });
    
    this.updateGridSquare = function(square, rowIdx, colIdx, noteType){
      this.grid[rowIdx][colIdx] = noteType;
      if( noteType == 1 ){
        square.classList.add('active');                
      }else{
        square.classList.remove('active');
      }
      if (colIdx === this.currentStep) this.updateOutputs();
      saveSettings();
      this.updateGridUI();
    }

    // register the document mouseup once (grid is rebuilt often)
    if (!this.onDocMouseUp) {
      this.documentListeners = this.documentListeners || [];
      this.onDocMouseUp = () => {
        this.gridDrawingType = null;
      };
      document.addEventListener('mouseup', this.onDocMouseUp);
      this.documentListeners.push(['mouseup', this.onDocMouseUp]);
    }
  }      
  
  rebuildGrid( oldOctaveStart = this.octaveStart ) {
    
    this.getScaleNotes();
        
    const oldLength = this.sequenceLength;
    const newLength = this.sequenceLength = this.measuresPerSeq * this.beatsPerMeasure;            

    const oldHeight = this.sequenceHeight;
    this.sequenceHeight = (this.octaveEnd - this.octaveStart) * this.notesOctLen + 1;
    
    // Calculate the shift in terms of rows, considering bottom-to-top octaves
    const octaveStartDiff = (this.octaveStart - oldOctaveStart) * this.notesOctLen;
    // Adjust shift based on the difference in grid heights (from bottom)
    const heightDiff = this.sequenceHeight - oldHeight;
    const rowShift = octaveStartDiff + heightDiff;

    // Create a new grid with the correct dimensions
    this.grid = Array(this.sequenceHeight).fill().map((_, rowIdx) => {
      // Map new row index to old row index, from bottom-up perspective
      const oldRowIdx = rowIdx - rowShift;

      // If the old row index is valid (within old grid bounds), copy and adjust length
      if (oldRowIdx >= 0 && oldRowIdx < oldHeight) {
        const oldRow = this.grid[oldRowIdx];
        if (newLength > oldLength) {
          return [...oldRow.slice(0, oldLength), ...Array(newLength - oldLength).fill(0)];
        } else {
          return oldRow.slice(0, newLength);
        }
      }
      // For rows that don't map to the old grid (new or shifted out), create empty row
      return Array(newLength).fill(0);
    });

    if (this.currentStep >= newLength) {
      this.currentStep = -1;
      this.nextStepTime = audioCtx?.currentTime;
    }    
    
    this.createGrid(this.isMinimized);
    this.div.querySelector('.sequencer-grid').classList.toggle('minimized', this.isMinimized);
    this.setupGridListeners();
    this.syncOctaveOutputs();
    this.updateOutputs();
    redrawConnectionLines();
    saveSettings();
  }

  // keep per-octave output nodes and this.outputs in sync with the octave range
  syncOctaveOutputs() {
    if (!audioCtx || !this.detuneNode) {  return;  }
    const numOctaves = this.octaveEnd - this.octaveStart;

    [this.octaveOutputNodes, this.octaveGateNodes].forEach(nodeMap => {
      nodeMap.forEach((node, octave) => {
        if (octave >= numOctaves) {
          node.stop();
          node.disconnect();
          nodeMap.delete(octave);
        }
      });
      for (let octave = 0; octave < numOctaves; octave++) {
        if (!nodeMap.has(octave)) {
          const node = audioCtx.createConstantSource();
          node.offset.value = 0;
          node.start();
          nodeMap.set(octave, node);
        }
      }
    });

    this.outputs = [
      { id: `${this.id}:frequency`, node: this.detuneNode },
      { id: `${this.id}:gate`, node: this.gateNode },
      ...Array.from({ length: numOctaves }, (_, i) => ({
        id: `${this.id}:octave${i}`,
        node: this.octaveOutputNodes.get(i)
      })),
      ...Array.from({ length: numOctaves }, (_, i) => ({
        id: `${this.id}:gate${i}`,
        node: this.octaveGateNodes.get(i)
      }))
    ];

    // drop connections from octave outputs that no longer exist
    const validOutputs = new Set(this.outputs.map(output => output.id));
    for (const sourceId of Array.from(connections.keys())) {
      const [sourceModuleId, outputName] = sourceId.split(':');
      if (parseInt(sourceModuleId) === this.id && /^(octave|gate)\d+$/.test(outputName) && !validOutputs.has(sourceId)) {
        connections.delete(sourceId);
      }
    }

    modules.forEach(module => updateModule(module));
  }

  createGrid(minimized = false) {
    let gridContainer = this.div.querySelector('.sequencer-grid');
    if (!gridContainer) {
      gridContainer = document.createElement('div');
      gridContainer.className = 'sequencer-grid';
      this.gridAndOutputsContainer.appendChild(gridContainer);
    }
    const gridSquareHeight = minimized ? 6 : 17;
    gridContainer.style.gridTemplateColumns = `repeat(${this.sequenceLength}, ${gridSquareHeight}px)`;
    gridContainer.style.gridTemplateRows = `repeat(${this.sequenceHeight}, ${gridSquareHeight}px)`;
    gridContainer.innerHTML = '';
    
    let measureset = this.sequenceLength; // Default fallback
    const preferredOrder = [4, 3, 5, 2, 6, 1, 7, 8, 9, 10];

    for (const divisor of preferredOrder) {
      if (this.measuresPerSeq % divisor === 0) {
        measureset = divisor * this.beatsPerMeasure;
        break;
      }
    }
    
    this.gridElements = [];
    for (let row = 0; row < this.sequenceHeight; row++) {
      const rowElements = [];
      const isOctaveRow = row % this.notesOctLen === 0;
      for (let col = 0; col < this.sequenceLength; col++) {
        const square = document.createElement('div');
        square.className = 'sequencer-square';
        square.dataset.row = row;
        square.dataset.col = col;
        if (isOctaveRow) {
          square.style.backgroundColor = col == 0 ? '#444433' : '#333322';
        } // Octave bg
        if (col % this.beatsPerMeasure === 0) {
          square.style.borderColor = '#666e44';
        } // Beat border
        if (col % measureset === 0) {
          square.style.borderColor = '#88774b';
        } // Measure border 
        square.classList.toggle('note', this.grid[row][col] === 1);
        square.classList.toggle('tie', this.grid[row][col] === 2);
        gridContainer.appendChild(square);
        rowElements.push(square);
      }
      this.gridElements.push(rowElements);
    }

    // Create octave outputs container
    let octaveOutputsContainer = this.div.querySelector('.sequencer-octave-outputs');
    if (!octaveOutputsContainer) {
      octaveOutputsContainer = document.createElement('div');
      octaveOutputsContainer.className = 'sequencer-octave-outputs';      
      this.gridAndOutputsContainer.appendChild(octaveOutputsContainer);
    }
    octaveOutputsContainer.innerHTML = '';
    const octaveRowHeight = `calc(${this.notesOctLen * (gridSquareHeight)}px)`;
    octaveOutputsContainer.style.gridTemplateRows = `repeat(${this.octaveEnd - this.octaveStart}, ${octaveRowHeight})`;
    octaveOutputsContainer.style.gridTemplateColumns = 'auto auto'; // Two columns for T and G
    octaveOutputsContainer.style.marginTop = `${gridSquareHeight}px`;

    // Add drag circles for each octave (frequency and gate)
    const numOctaves = this.octaveEnd - this.octaveStart;
    for (let octave = 0; octave < numOctaves; octave++) {
      const freqDragCircle = this.createOutputCircle({
        id: `${this.id}:octave${octave}`,
        label: 'T',
        container: octaveOutputsContainer,
        index: 0
      });
      freqDragCircle.style.gridRow = `${numOctaves - octave} / span 1`;
      freqDragCircle.style.gridColumn = '1 / 2';
      this[`octave${octave}Drag`] = freqDragCircle;

      const gateDragCircle = this.createOutputCircle({
        id: `${this.id}:gate${octave}`,
        label: 'G',
        container: octaveOutputsContainer,
        index: 1
      });
      gateDragCircle.style.gridRow = `${numOctaves - octave} / span 1`;
      gateDragCircle.style.gridColumn = '2 / 3';
      this[`gate${octave}Drag`] = gateDragCircle;
    }
    
    this.setupConnectionListeners();
  }  

  updateToMinimize(shouldMinimize){
    super.updateToMinimize(shouldMinimize);
    this.div.querySelector('.sequencer-grid').classList.toggle('minimized', shouldMinimize);
    
    this.createGrid(shouldMinimize);
    this.setupGridListeners();
    this.updateOutputs();
    redrawConnectionLines();
  }
  
  destroyAudio() {
    if (this.detuneNode) {
      this.detuneNode.stop();
      this.detuneNode.disconnect();
    }
    if (this.gateNode) {
      this.gateNode.stop();
      this.gateNode.disconnect();
    }
    this.octaveOutputNodes.forEach(node => {
      node.stop();
      node.disconnect();
    });
    this.octaveOutputNodes.clear();
    this.octaveGateNodes.forEach(node => {
      node.stop();
      node.disconnect();
    });
    this.octaveGateNodes.clear();
    if (this.gateInputNode) this.gateInputNode.disconnect();
    if (this.tempoInputNode) this.tempoInputNode.disconnect();
    if (this.gatetInputNode) this.gatetInputNode.disconnect();
    if (this.glideInputNode) this.glideInputNode.disconnect();
    if (this.updateFrame) {
      cancelAnimationFrame(this.updateFrame);
      this.updateFrame = null;
    }
    super.destroyAudio();
  }

  serialize() {
    return {
      ...super.serialize(),
      tempo: this.tempo,
      scale: this.scale,
      gatet: this.gatet,
      glide: this.glide,
      grid: this.grid,
      measuresPerSeq: this.measuresPerSeq,
      beatsPerMeasure: this.beatsPerMeasure,
      octaveStart: this.octaveStart,
      octaveEnd: this.octaveEnd
    };
  }
}

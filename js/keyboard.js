/*
  js/keyboard.js

  KeyboardModule.
*/

class KeyboardModule extends BaseModule {
  constructor(id, posX, posY, hue, sat, savedData = {}) {
    super(id, 'keyboard', posX, posY, hue, sat, savedData);
    this.activeNote = null;
    this.isMouseDown = false;
    this.isHold = savedData?.isHold !== undefined ? savedData?.isHold : false;
    this.midiOn = savedData?.midiOn !== undefined ? savedData?.midiOn : true;
    this.rootOffset = savedData?.rootOffset !== undefined ? parseFloat(savedData.rootOffset) : -7;
    this.lastNote = savedData?.lastNote !== undefined ? parseFloat(savedData.lastNote) : 13;
    this.updateNotes();
    this.createUI();    
    this.setupEventListeners();
    
    this.keyToNoteOffset = {
      'c': 0,  // Root note (white)
      'v': 2,  // D (white)
      'b': 4,  // E (white)
      'n': 5,  // F (white)
      'm': 7,  // G (white)
      ',': 9,  // A (white)
      '.': 11, // B (white)
      '/': 12, // C (white, octave above)
      'x': -2, // B (white, below root)
      'z': -4, // A (white, two below root)
      's': 1,  // C# (black)
      'f': 3,  // D# (black)
      'g': 6,  // F# (black)
      'j': 8,  // G# (black)
      'k': 10  // A# (black)
    };
    this.pressedKeys = [];
    this.pitchBendCents = 0;
    this.glideTime = 0;
  }
  
  updateNotes() {
    const isBlack = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0];
    this.notes = [];
    for (let i = this.rootOffset; i < this.lastNote; i++) {
      this.notes.push({
        offsetNote: i,
        isBlack: isBlack[mod(i, isBlack.length)] === 1
      });
    }
  }
  
  addKeyPress( offsetNote, velocity ) {
    if (this.pressedKeys.findIndex(entry => entry.offsetNote === offsetNote) === -1) {
      this.pressedKeys.push({ offsetNote, velocity });
    }
    this.updateActiveNote();
  }
    
  getNoteIndexByOffset(offset) {
    return this.notes.findIndex(note => note.offsetNote === offset);
  }

  createUI() {
    this.createModuleGui('Keys');
    
    this.div.classList.add('note-module');
    
    const controlsContainer = document.createElement('div');
    controlsContainer.className = 'rando-controls-container';
    
    this.rootOffsetInput = this.createText({
      id: `${this.id}:rootOffset`,
      value: this.rootOffset,
      width: '30px',
      container: controlsContainer,
    }).input;

    this.lastNoteInput = this.createText({
      id: `${this.id}:lastNote`,
      value: this.lastNote,
      width: '30px',
      container: controlsContainer,
    }).input;       

    this.holdButton = document.createElement('button');
    this.holdButton.className = 'hold-toggle';
    this.holdButton.textContent = 'Hold';
    this.holdButton.classList.toggle('active', this.isHold);
    controlsContainer.appendChild(this.holdButton);
    
    this.midiButton = document.createElement('button');
    this.midiButton.className = 'midi-toggle';
    this.midiButton.textContent = 'MIDI';    
    controlsContainer.appendChild(this.midiButton);

    this.div.appendChild(controlsContainer);

    this.drawKeyboard(this.isMinimized);

    this.createOutputCircles([
      { id: `${this.id}:frequency`, label: 'T' },
      { id: `${this.id}:gate`, label: 'G' }
    ]);
  }
  
  drawKeyboard(shouldMinimize) {
    const existingKeyboard = this.div.querySelector('.keyboard-container');
    if (existingKeyboard) {
      existingKeyboard.remove();
    }

    const keyboardContainer = document.createElement('div');
    keyboardContainer.className = 'keyboard-container';

    const whiteKeys = this.notes.filter(note => !note.isBlack);
    const whiteKeyWidth = shouldMinimize ? 17 : 22;
    whiteKeys.forEach((note, index) => {
      const key = document.createElement('div');
      key.className = 'key';
      key.dataset.offsetNote = note.offsetNote;
      key.style.width = `${whiteKeyWidth}px`;
      keyboardContainer.appendChild(key);
      this[`key_${note.offsetNote}`] = key;
    });

    const blackKeys = this.notes.filter(note => note.isBlack);
    const blackKeyWidth = shouldMinimize ? 10 : 12;
    blackKeys.forEach((note, index) => {
      const key = document.createElement('div');
      key.className = 'key black';
      key.dataset.offsetNote = note.offsetNote;
      key.style.width = `${blackKeyWidth}px`;
      let whiteKeyIndex = whiteKeys.findIndex(wn => wn.offsetNote > note.offsetNote);
      whiteKeyIndex = whiteKeyIndex === -1 ? whiteKeys.length : whiteKeyIndex;
      const leftOffset = whiteKeyIndex * whiteKeyWidth - blackKeyWidth / 2;
      key.style.left = `${leftOffset}px`;
      keyboardContainer.appendChild(key);
      this[`key_${note.offsetNote}`] = key;
    });

    this[`key_0`].classList.add('root');

    this.div.appendChild(keyboardContainer);

    // Re-attach event listeners to new keys
    const keys = keyboardContainer.querySelectorAll('.key');
    keys.forEach(key => {
      key.addEventListener('mousedown', (e) => {
        e.preventDefault();
        this.isMouseDown = true;
        const offsetNote = parseFloat(key.dataset.offsetNote);
        this.pressedKeys = [];
        this.addKeyPress(offsetNote, 127);
      });

      key.addEventListener('mouseenter', () => {
        if (this.isMouseDown) {
          const offsetNote = parseFloat(key.dataset.offsetNote);
          this.pressedKeys = [];
          this.addKeyPress(offsetNote, 127);
        }
      });
    });
    redrawConnectionLines();
  }

  initializeAudio(audioCtx) {
    this.detuneNode = audioCtx.createConstantSource();
    this.detuneNode.offset.value = 0;
    this.detuneNode.start();

    this.gateNode = audioCtx.createConstantSource();
    this.gateNode.offset.value = 0;
    this.gateNode.start();

    this.initMidi();
    
    this.inputs = [];
    this.outputs = [
      { id: `${this.id}:frequency`, node: this.detuneNode },
      { id: `${this.id}:gate`, node: this.gateNode }
    ];        
    super.initializeAudio(audioCtx);
  }

  updateOutputs() {
    if (!this.detuneNode || !this.gateNode) return;

    if (this.activeNote) {
      // pitch plus MIDI pitch bend (+/- 2 semitones)
      const cents = this.activeNote.offsetNote * 100 + (this.pitchBendCents || 0);
      this.detuneNode.offset.setValueAtTime( cents, audioCtx.currentTime );
      this.gateNode.offset.setValueAtTime(1, audioCtx.currentTime);
    } else {
      this.gateNode.offset.setValueAtTime(0, audioCtx.currentTime);
    }
    
    this.midiButton.classList.toggle('note-on', this.activeNote!=null);
  }

  setupEventListeners() {
    super.setupEventListeners();

    this.div.addEventListener('mouseup', () => {
      this.isMouseDown = false;
      if (!this.isHold) {
        this.pressedKeys = [];
        this.updateActiveNote();
      }
    });

    this.div.addEventListener('mouseleave', () => {
      if (!this.isHold) {
        this.isMouseDown = false;
        this.pressedKeys = [];
        this.updateActiveNote();
      }
    });

    this.holdButton.addEventListener('click', () => {
      this.toggleHold();
      if (!this.isHold && !this.isMouseDown) {
        this.pressedKeys = [];
        this.updateActiveNote();
      }
    });
    
    this.midiButton.addEventListener('click', () => {
      this.toggleMidi();
    });
    
    this.setupTextListener(
      this.rootOffsetInput,
      'rootOffset',
      (value) => {
          return clamp( value, -72, 0 );
      },  
      () => {
        this.rootOffset = Math.min( this.rootOffset, this.lastNote-1 );
        this.updateNotes();
        this.drawKeyboard(this.isMinimized);
        this.clearOutOfRangeNotes();
      }
    );

    this.setupTextListener(
      this.lastNoteInput,
      'lastNote',
      (value) => {
          return clamp( value, 5, 72 );
      },
      () => {
        this.updateNotes();
        this.drawKeyboard(this.isMinimized);
        this.clearOutOfRangeNotes();
      }
    );
    
    this.documentListeners = this.documentListeners || [];
    this.onDocKeyDown = (e) => {
      if (e.repeat) return;
      if (isTypingTarget(e.target)) return;
      const key = e.key.toLowerCase();
      if (this.keyToNoteOffset[key] === undefined) return;

      e.preventDefault();
      this.addKeyPress(this.keyToNoteOffset[key], 127);
    };
    document.addEventListener('keydown', this.onDocKeyDown);
    this.documentListeners.push(['keydown', this.onDocKeyDown]);

    this.onDocKeyUp = (e) => {
      if (isTypingTarget(e.target)) return;
      const key = e.key.toLowerCase();
      if (this.keyToNoteOffset[key] === undefined) return;

      e.preventDefault();
      const offsetNote = this.keyToNoteOffset[key];
      this.pressedKeys = this.pressedKeys.filter(entry => entry.offsetNote !== offsetNote);
      this.updateActiveNote();
    };
    document.addEventListener('keyup', this.onDocKeyUp);
    this.documentListeners.push(['keyup', this.onDocKeyUp]);
  }

  // after the low/high note range changes, drop pressed notes that are no longer on the keyboard
  clearOutOfRangeNotes() {
    this.pressedKeys = this.pressedKeys.filter(entry =>
      entry.offsetNote >= this.rootOffset && entry.offsetNote < this.lastNote);
    this.updateActiveNote();
  }

  updateActiveNote() {
    const keys = this.div.querySelectorAll('.key');
    keys.forEach(key => {
      key.classList.remove('active');
      key.classList.remove('pressed');
    });

    if (this.pressedKeys.length === 0) {
      this.activeNote = null;
      this.updateOutputs();
      return;
    }

    this.pressedKeys.forEach(entry => {
      const noteIndex = this.getNoteIndexByOffset(entry.offsetNote);
      if (noteIndex !== -1) {
        const keyElement = this[`key_${this.notes[noteIndex].offsetNote}`];
        if (keyElement) {
          keyElement.classList.add('pressed');
        }
      }
    });

    const latestEntry = this.pressedKeys[this.pressedKeys.length - 1];
    this.activeNote = { offsetNote: latestEntry.offsetNote, velocity: latestEntry.velocity };
    const noteIndex = this.getNoteIndexByOffset(latestEntry.offsetNote);
    if (noteIndex !== -1) {
      const keyElement = this[`key_${this.notes[noteIndex].offsetNote}`];
      if (keyElement) {
        keyElement.classList.add('active');
      }
    }
    this.updateOutputs();
  }
  
  toggleHold() {
    this.isHold = !this.isHold;
    this.holdButton.classList.toggle('active', this.isHold);
    saveSettings();
  }

  initMidi() {
    if (navigator.requestMIDIAccess) {
      navigator.requestMIDIAccess({ sysex: false }).then(
        (midiAccess) => {
          const updateMidiButton = () => {
            const hasInputs = midiAccess.inputs.size > 0;
            this.midiButton.classList.toggle('available', hasInputs);
            this.midiButton.classList.toggle('off', !this.midiOn && hasInputs);
            
            const inputs = midiAccess.inputs.values();
            for (let input of inputs) {
              input.onmidimessage = this.handleMIDIMessage.bind(this);
            }
          };

          updateMidiButton();
          midiAccess.onstatechange = () => updateMidiButton();
        }, 
        () => {
          this.midiButton.classList.toggle('unavailable', true);
        }
      );
    } else {
      this.midiButton.classList.toggle('unavailable', true);
    }
  }
  
  toggleMidi() {
    this.midiOn = !this.midiOn;
    this.midiButton.classList.toggle('off', !this.midiOn);
    saveSettings();
  }

  handleMIDIMessage(message) {
    if( !this.midiOn ){  return;  }
    console.log(`MIDI Message: Command=${message.data[0]}, Data1=${message.data[1]}, Data2=${message.data[2]}`);
    const command = message.data[0];
    const note = message.data[1];
    const velocity = message.data[2];

    let channel;
    if (command >= 144 && command <= 159) {
      channel = (command - 144) + 1; // Note On
      if (velocity > 0) {
        this.midiNoteOn(note, velocity, channel);
      } else {
        this.midiNoteOff(note, channel);
      }
    } else if (command >= 128 && command <= 143) {
      channel = (command - 128) + 1; // Note Off
      this.midiNoteOff(note, channel);
    } else if (command >= 224 && command <= 239) {
      const pitchBendValue = (message.data[2] << 7) + message.data[1]; // Combine MSB and LSB
      channel = (command - 224) + 1; // Pitch Bend
      this.midiPitchBend(pitchBendValue, channel);
    }
  }
  
  midiNoteOn(note, velocity, channel) {
    const offsetNote = note - 60;  //C4 = 0;
    this.addKeyPress(offsetNote, velocity);
    //const baseDetune = (note - 69) * 100;
    //const effectiveGlideTime = this.pressedKeys.length > 1 ? glideTime : smallAudioTime;
    //const playGain = 0.1 + (velocity / 127) * 0.8;
  }

  midiNoteOff(note, channel) {
    const offsetNote = note - 60; // C4 = 0;
    this.pressedKeys = this.pressedKeys.filter(item => item.offsetNote !== offsetNote);
    this.updateActiveNote();    
  }

  midiPitchBend(pitchBendValue, channel) {
    // 0..16383, center 8192 -> -200..+200 cents
    this.pitchBendCents = ((pitchBendValue / 16383) * 400) - 200;
    this.updateOutputs();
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
    super.destroyAudio();
  }

  updateToMinimize(shouldMinimize){
    super.updateToMinimize(shouldMinimize);
    
    this.drawKeyboard(shouldMinimize);
    redrawConnectionLines();
  }
  
  serialize() {
    return {
       ...super.serialize(),
      isHold: this.isHold,
      midiOn: this.midiOn,
      rootOffset: this.rootOffset,
      lastNote: this.lastNote
    };
  }
}

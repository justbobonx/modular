/*
  js/memo.js

  MemoModule.
*/

class MemoModule extends BaseModule {
  constructor(id, posX, posY, hue, sat, savedData = {}) {
    super(id, 'memo', posX, posY, hue, sat, savedData);
    this.text = savedData?.text;
    // older saves stored the placeholder markup itself as the text
    if (this.text === '<i>Click to edit</i>') {  this.text = '';  }
    this.width = savedData?.width || '200px';    
    this.createUI();
    this.setupEventListeners();
  }

  createUI() {
    this.createModuleGui('');

    this.header.style.height = '24px';
    
    this.textDiv = document.createElement('div');
    this.textDiv.className = 'memo-text';
    this.renderText();
    this.textDiv.style.width = this.width;
    this.div.appendChild(this.textDiv);
  }

  setupEventListeners() {
    super.setupEventListeners();

    this.textDiv.addEventListener('click', (e) => {
      if (e.target && e.target.closest('a')) {  return;  } // let links open without entering edit mode
      const memoMod = this; 
      const input = document.createElement('textarea');
      input.value = memoMod.text || '';
      input.className = 'memo-text-input';
      input.style.width = memoMod.width;

      memoMod.textDiv.replaceWith(input);
      input.focus();
      
      const endEdit = function(e){        
        if (e && e.target && e.type !="blur" && input.contains(e.target)) return; // Skip our clicks
        
        document.removeEventListener('mousedown', endEdit);
        input.removeEventListener('blur', endEdit);
      
        memoMod.text = input.value;
        memoMod.width = input.style.width;
        memoMod.textDiv.style.width = memoMod.width;
        memoMod.renderText();
        input.replaceWith(memoMod.textDiv);
        
        saveSettings();
      }
    
      document.addEventListener('mousedown', endEdit );      	
      input.addEventListener('blur', endEdit );

      input.addEventListener('keydown', (e) => {
        e.stopPropagation(); // Prevent keys from other controls
        if (e.key === 'Enter' && e.shiftKey) {
          endEdit();
        }
      });
    });
  }

  // safe formatting tags only (b, strong, i, em, u, br, http/https links), with placeholder when empty
  renderText() {
    const isEmpty = !this.text;
    if (isEmpty) {
      this.textDiv.textContent = 'Click to edit';
    } else {
      this.textDiv.replaceChildren(sanitizeMemoHtml(this.text));
    }
    this.textDiv.classList.toggle('memo-placeholder', isEmpty);
  }

  initializeAudio(audioCtx) {
    this.inputs = [];
    this.outputs = [];
    super.initializeAudio(audioCtx);
  }

  updateToMinimize(shouldMinimize) {
    super.updateToMinimize(shouldMinimize);
    this.textDiv.style.width = shouldMinimize ? '120px' : this.width;    
  }
  
  serialize() {
    return {
      ...super.serialize(),
      text: this.text,
      width: this.width
    };
  }
}

window.moduleTypes = [
  { type: 'keyboard', label: 'Keyboard', classConstructor: KeyboardModule, baseHue: 180 },
  { type: 'sequencer', label: 'Sequencer', classConstructor: SequencerModule, baseHue: 200 },
  { type: 'cv', label: 'CV', classConstructor: CVModule, baseHue: 200, saturation: 22 },
  { type: 'adsr', label: 'ADSR', classConstructor: ADSRModule, baseHue: 220 },
  { type: 'router', label: 'Router', classConstructor: RouterModule, baseHue: 245 },
  { type: 'oscillator', label: 'Oscillator', classConstructor: OscillatorModule, baseHue: 40 },
  { type: 'whitenoise', label: 'WhiteNoise', classConstructor: WhiteNoiseModule, baseHue: 60 },
  { type: 'gain', label: 'Gain', classConstructor: GainModule, baseHue: 150 },
  { type: 'filter', label: 'Filter', classConstructor: FilterModule, baseHue: 115 },
  { type: 'distortion', label: 'Distortion', classConstructor: DistortionModule, baseHue: 90 },
  { type: 'masterout', label: 'MasterOut', classConstructor: MasterOutModule, baseHue: 0 },
  { type: 'visualizer', label: 'Visualizer', classConstructor: VisualizerModule, baseHue: 300 },  
  { type: 'memo', label: 'Memo', classConstructor: MemoModule, baseHue: 0, saturation: 0 }
];

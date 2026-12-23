/*
  js/master_out.js

  MasterOutModule.
*/

class MasterOutModule extends BaseModule {
  constructor(id, posX, posY, hue, sat, savedData = {}) {
    super(id, 'masterout', posX, posY, hue, sat, savedData);
    this.gain = savedData?.gain !== undefined ? parseFloat(savedData.gain) : 0.5;
    this.gainRangeArray = [0, 1];
    this.gainValueArray = [0, 1];
    this.createUI();
    this.setupEventListeners();    
  }

  createUI() {
    this.createModuleGui('Out');

    this.addAudioInput();

    this.pGain = this.createSlider({
      id: 'gain',
      rangeArray: this.gainRangeArray,
      valueArray: this.gainValueArray,
      value: this.gain,
      unit: '',
      hasDropCircle: false,
      paramName: 'gain'
    });
  }

  initializeAudio(audioCtx) {
    this.node = audioCtx.createGain();
    this.node.gain.value = this.gain;
    this.node.connect(audioCtx.destination);

    this.inputs = [
      { id: `${this.id}:audio`, nodeOrParam: this.node }
    ];
    this.outputs = [];        
    super.initializeAudio(audioCtx);        
  }	

  setupEventListeners() {
    super.setupEventListeners();
    this.setupSliderListener(
      this.pGain.slider,
      this.pGain.valueInput,
      'gain',
      '',
      ()=>{
        if( this.node && audioCtx ){
          this.node.gain.setValueAtTime(this.gain, audioCtx.currentTime);
        }
      },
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

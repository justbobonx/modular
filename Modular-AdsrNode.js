/*
 * Modular-AdsrNode.js
 *
 * An ADSR envelope processor for use in an AdsrNode extension of Web Audio AudioNode.
 */
class ADSRProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'attack', defaultValue: 0.1, minValue: 0, maxValue: 10 },
      { name: 'decay', defaultValue: 0.2, minValue: 0, maxValue: 10 },
      { name: 'sustain', defaultValue: 0.7, minValue: 0, maxValue: 1 },
      { name: 'release', defaultValue: 0.3, minValue: 0, maxValue: 10 }
    ];
  }

  constructor() {
    super();
    this.state = 'idle';
    this.envelope = 0;
    this.gateTime = null;
    this.releaseStartTime = null;
    this.releaseStartEnvelope = 0;
    this.lastGate = 0;
    this.attackStartEnvelope = 0;
    this.minTime = 12 / sampleRate;
  }

  process(inputs, outputs, parameters) {
    const output = outputs[0][0];
    const gateInput = inputs[0]?.[0] || [];
    const attack = parameters.attack;
    const decay = parameters.decay;
    const sustain = parameters.sustain;
    const release = parameters.release;
    
    //console.log( attack[0], decay[0], sustain[0], release[0] );

    for (let i = 0; i < output.length; i++) {
      const sampleTime = currentTime + i / sampleRate;
      const gateValue = gateInput.length > i ? gateInput[i] : 0;
      const attackTime = Math.max(attack.length > 1 ? attack[i] : attack[0], this.minTime);
      const decayTime = Math.max(decay.length > 1 ? decay[i] : decay[0], this.minTime);
      const sustainLevel = sustain.length > 1 ? sustain[i] : sustain[0];
      const releaseTime = Math.max(release.length > 1 ? release[i] : release[0], this.minTime);

      const gateOnTrigger = this.lastGate < 0.95 && gateValue >= 0.95;
      const gateOffTrigger = this.lastGate > 0.05 && gateValue <= 0.05;
      if (gateOnTrigger) {
        this.gateTime = sampleTime;
        this.attackStartEnvelope = this.envelope;  //retriggers, it could be nonzero
        this.state = 'attack';
      } else if (gateOffTrigger && this.gateTime !== null) {
        this.state = 'release';
        this.releaseStartTime = sampleTime;
        this.releaseStartEnvelope = this.envelope;
        this.gateTime = null;
      }
      this.lastGate = gateValue;

      if (this.state === 'attack') {
        const t = sampleTime - this.gateTime;
        if (t < attackTime) {
          const dt = t / attackTime;
          this.envelope = this.attackStartEnvelope + dt * (1 - this.attackStartEnvelope);
        } else {
          this.envelope = 1;
          this.state = 'decay';
        }
      } else if (this.state === 'decay') {
        const t = sampleTime - this.gateTime - attackTime;
        if (t < decayTime) {
          this.envelope = 1 - (t / decayTime) * (1 - sustainLevel);
        } else {
          this.envelope = sustainLevel;
          this.state = 'sustain';
        }
      } else if (this.state === 'sustain') {
        this.envelope = sustainLevel;
      } else if (this.state === 'release') {
        const t = sampleTime - this.releaseStartTime;
        if (t < releaseTime) {
          this.envelope = this.releaseStartEnvelope * (1 - t / releaseTime);
        } else {
          this.envelope = 0;
          this.state = 'idle';
        }
      }

      output[i] = this.envelope;
    }

    return true;
  }
}

registerProcessor('adsrProcessor', ADSRProcessor);
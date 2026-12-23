/*
  js/adsr.js

  ADSRModule.
*/

class ADSRModule extends BaseModule {
  constructor(id, posX, posY, hue, sat, savedData = {}) {
    super(id, 'adsr', posX, posY, hue, sat, savedData);
    this.attack = savedData?.attack !== undefined ? parseFloat(savedData.attack) : 0.1;
    this.decay = savedData?.decay !== undefined ? parseFloat(savedData.decay) : 0.2;
    this.sustain = savedData?.sustain !== undefined ? parseFloat(savedData.sustain) : 0.7;
    this.release = savedData?.release !== undefined ? parseFloat(savedData.release) : 0.3;
    this.attackRangeArray = [0, 0.5, 1];
    this.attackValueArray = [0, 1, 2];
    this.decayRangeArray = [0, 0.5, 1];
    this.decayValueArray = [0, 0.5, 1];
    this.sustainRangeArray = [0, 1];
    this.sustainValueArray = [0, 1];
    this.releaseRangeArray = [0, 0.5, 1];
    this.releaseValueArray = [0, 0.3, 10];    
    
    this.graphWidthNrm = 264;
    this.graphWidthMin = 190;
    this.graphHeightNrm = 100;
    this.graphHeightMin = 65;
    
    this.createUI();
    this.setupEventListeners();
  }

  createUI() {
    this.createModuleGui('ADSR');

    this.addAudioInput();

    // Create first row: ATT and DEC
    const row1 = document.createElement('div');
    row1.className = 'adsr-slider-row';

    this.pAttack = this.createSlider({
      id: `${this.id}:attack`,
      rangeArray: this.attackRangeArray,
      valueArray: this.attackValueArray,
      value: this.attack,
      unit: 's',
      hasDropCircle: true,
      paramName: 'att'
    });
    row1.appendChild(this.pAttack.container);

    this.pDecay = this.createSlider({
      id: `${this.id}:decay`,
      rangeArray: this.decayRangeArray,
      valueArray: this.decayValueArray,
      value: this.decay,
      unit: 's',
      hasDropCircle: true,
      paramName: 'dec'
    });
    row1.appendChild(this.pDecay.container);

    this.div.appendChild(row1);

    // Create second row: SUST and REL
    const row2 = document.createElement('div');
    row2.className = 'adsr-slider-row';

    this.pSustain = this.createSlider({
      id: `${this.id}:sustain`,
      rangeArray: this.sustainRangeArray,
      valueArray: this.sustainValueArray,
      value: this.sustain,
      unit: '',
      hasDropCircle: true,
      paramName: 'sus'
    });
    row2.appendChild(this.pSustain.container);

    this.pRelease = this.createSlider({
      id: `${this.id}:release`,
      rangeArray: this.releaseRangeArray,
      valueArray: this.releaseValueArray,
      value: this.release,
      unit: 's',
      hasDropCircle: true,
      paramName: 'rel'
    });
    row2.appendChild(this.pRelease.container);

    this.div.appendChild(row2);

    const svgContainer = document.createElement('div');
    svgContainer.className = 'envelope-svg';
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('width', this.isMinimized ? this.graphWidthMin : this.graphWidthNrm );
    this.svg.setAttribute('height', this.isMinimized ? this.graphHeightMin : this.graphHeightNrm);
    svgContainer.appendChild(this.svg);
    this.div.appendChild(svgContainer);    

    this.createOutputCircles([{ id: `${this.id}:level`, label: 'E' }]);

    this.setupControlPoints();
    this.updateEnvGraph();
  }

  ADSRNode = class extends AudioWorkletNode {
    constructor(context) {
      super(context, 'adsrProcessor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        parameterData: {
          attack: 0.1,
          decay: 0.2,
          sustain: 0.7,
          release: 0.3
        }
      });
    }
  }

  initializeAudio(audioCtx) {
    this.node = new this.ADSRNode(audioCtx);
    var attack = this.node.parameters.get('attack')
    // base values come from the parameterNodes constant sources (sum/mod inputs)
    this.node.parameters.get('attack').value = 0;
    this.node.parameters.get('decay').value = 0;
    this.node.parameters.get('sustain').value = 0;
    this.node.parameters.get('release').value = 0;

    this.inputs = [
      { id: `${this.id}:audio`, nodeOrParam: this.node },
      { id: `${this.id}:attack`, nodeOrParam: this.node.parameters.get('attack') },
      { id: `${this.id}:decay`, nodeOrParam: this.node.parameters.get('decay') },
      { id: `${this.id}:sustain`, nodeOrParam: this.node.parameters.get('sustain') },
      { id: `${this.id}:release`, nodeOrParam: this.node.parameters.get('release') }
    ];
    this.outputs = [
      { id: `${this.id}:level`, node: this.node }
    ];
    super.initializeAudio(audioCtx);
  }

  setupControlPoints() {
    this.controlPoints = [];

    const createControlPoint = (type) => {
      const point = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      point.setAttribute('r', '2');
      point.setAttribute('fill', `hsla(${this.hue}, 50%, 60%)`);
      point.setAttribute('stroke', `hsla(${this.hue}, 50%, 80%)`);
      point.setAttribute('stroke-width', '1');
      point.classList.add('control-point');
      point.style.cursor = 'pointer';
      //point.style.visibility = 'hidden';
      this.svg.appendChild(point);
      this.controlPoints.push({ element: point, type });
      return point;
    };

    // Create control points
    ['attack', 'decay', 'release'].forEach(type => {
      createControlPoint(type);
    });

    // Show/hide control points on hover
    this.svg.addEventListener('mouseenter', () => {
      this.controlPoints.forEach(point => {
        point.element.setAttribute('r', '5');
      });
    });
    this.svg.addEventListener('mouseleave', () => {
      this.controlPoints.forEach(point => {
        if( draggedPoint==null ){
          point.element.setAttribute('r', '2');
        }
      });
    });

    // Dragging logic
    let draggedPoint = null;

    this.controlPoints.forEach(point => {
      point.element.addEventListener('mousedown', (e) => {
        e.preventDefault();
        draggedPoint = point;
      });
    });

    this.documentListeners = this.documentListeners || [];
    this.onDocMouseMove = (e) => {
      if (!draggedPoint) return;
      e.preventDefault();
      const rect = this.svg.getBoundingClientRect();
      let x = e.clientX - rect.left;
      let y = e.clientY - rect.top;
      const width = this.isMinimized ? this.graphWidthMin : this.graphWidthNrm;
      const height = this.isMinimized ? this.graphHeightMin : this.graphHeightNrm;
      const totalTime = this.attack + this.decay + this.release + 1;
      const xScale = width / totalTime;
      
      x = clamp(x, 0, width);
      y = clamp(y, 0, height);

      this.updateParameterFromDrag(draggedPoint.type, x, y);
    };
    document.addEventListener('mousemove', this.onDocMouseMove);
    this.documentListeners.push(['mousemove', this.onDocMouseMove]);

    this.onDocMouseUp = (e) => {
      if (draggedPoint) {
        const rect = this.svg.getBoundingClientRect();
        const isOutside = e.clientX < rect.left || e.clientX > rect.right || 
                         e.clientY < rect.top || e.clientY > rect.bottom;
        
        if (isOutside) {
          this.controlPoints.forEach(point => {
            point.element.setAttribute('r', '2');
          });
        }
      }
      draggedPoint = null;      
    };
    document.addEventListener('mouseup', this.onDocMouseUp);
    this.documentListeners.push(['mouseup', this.onDocMouseUp]);
  }
  
  updateEnvGraph() {
    const attack = this.attack;
    const decay = this.decay;
    const sustain = this.sustain;
    const release = this.release;
    const totalTime = attack + decay + release + 1; // +1 for sustain phase
    const width = this.isMinimized ? this.graphWidthMin : this.graphWidthNrm;
    const height = this.isMinimized ? this.graphHeightMin : this.graphHeightNrm;
    const xScale = width / totalTime;
    const yScale = height;

    // Clear SVG
    this.svg.innerHTML = '';

    // Background
    const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bgRect.setAttribute('x', '0');
    bgRect.setAttribute('y', '0');
    bgRect.setAttribute('width', width);
    bgRect.setAttribute('height', height);
    bgRect.setAttribute('fill', '#000000');
    this.svg.appendChild(bgRect);

    // Filled envelope
    const fillPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const fillD = [
      `M 0 ${height}`,
      `L ${attack * xScale} 0`,
      `L ${(attack + decay) * xScale} ${height - sustain * yScale}`,
      `L ${(attack + decay + 1) * xScale} ${height - sustain * yScale}`,
      `L ${(attack + decay + 1 + release) * xScale} ${height}`,
      `L ${width} ${height}`,
      `L 0 ${height}`
    ].join(' ');
    fillPath.setAttribute('d', fillD);
    fillPath.setAttribute('fill', `hsla(${this.hue}, 50%, 20%)`);
    this.svg.appendChild(fillPath);

    // Outline
    const outlinePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const outlineD = [
      `M 0 ${height}`,
      `L ${attack * xScale} 0`,
      `L ${(attack + decay) * xScale} ${height - sustain * yScale}`,
      `L ${(attack + decay + 1) * xScale} ${height - sustain * yScale}`,
      `L ${(attack + decay + 1 + release) * xScale} ${height}`
    ].join(' ');
    outlinePath.setAttribute('d', outlineD);
    outlinePath.setAttribute('stroke', `hsl(${this.hue}, 50%, 70%)`);
    outlinePath.setAttribute('stroke-width', '2');
    outlinePath.setAttribute('fill', 'none');
    this.svg.appendChild(outlinePath);
    
    this.controlPoints.forEach(point => {
      this.svg.appendChild(point.element);
      if (point.type === 'attack') {
        point.element.setAttribute('cx', attack * xScale);
        point.element.setAttribute('cy', 0);
      } else if (point.type === 'decay') {
        point.element.setAttribute('cx', (attack + decay) * xScale);
        point.element.setAttribute('cy', height - sustain * yScale);
      } else if (point.type === 'release') {
        point.element.setAttribute('cx', (attack + decay + 1) * xScale);
        point.element.setAttribute('cy', height - sustain * yScale);
      }
    });
  }

  updateParameterFromDrag(type, x, y) {
    const width = this.isMinimized ? this.graphWidthMin : this.graphWidthNrm;
    const height = this.isMinimized ? this.graphHeightMin : this.graphHeightNrm;
    const totalTime = this.attack + this.decay + this.release + 1;
    const xScale = width / totalTime;

    if (type === 'attack') {
      const newAttack = clamp(x / xScale, this.attackValueArray[0], this.attackValueArray[2]);
      this.updateParameter('attack', newAttack, () => {
        this.pAttack.slider.value = this.valueToSlider(newAttack, this.attackRangeArray, this.attackValueArray);
        this.pAttack.valueInput.value = newAttack.toFixed(2);
        this.updateEnvGraph();
      });
    } else if (type === 'decay') {
      const newDecay = clamp(x / xScale - this.attack, this.decayValueArray[0], this.decayValueArray[2]);
      const newSustain = clamp(1 - y / height, this.sustainValueArray[0], this.sustainValueArray[1]);
      this.updateParameter('decay', newDecay, () => {
        this.pDecay.slider.value = this.valueToSlider(newDecay, this.decayRangeArray, this.decayValueArray);
        this.pDecay.valueInput.value = newDecay.toFixed(2);
        this.updateEnvGraph();
      });
      this.updateParameter('sustain', newSustain, () => {
        this.pSustain.slider.value = this.valueToSlider(newSustain, this.sustainRangeArray, this.sustainValueArray);
        this.pSustain.valueInput.value = newSustain.toFixed(2);
        this.updateEnvGraph();
      });
    } else if (type === 'release') {
      // Calculate new release such that
      //   (attack + decay + 1) scales to x,
      //   (attack + decay + 1 + newRelease) = width
      const noReleaseDuration = this.attack + this.decay + 1;
      const noReleaseXScale = x / noReleaseDuration;
      const newRelease = clamp((width - x) / noReleaseXScale, this.releaseValueArray[0], this.releaseValueArray[2]);
      const newSustain = clamp(1 - y / height, this.sustainValueArray[0], this.sustainValueArray[1]);
      
      this.updateParameter('release', newRelease, () => {
        this.pRelease.slider.value = this.valueToSlider(newRelease, this.releaseRangeArray, this.releaseValueArray);
        this.pRelease.valueInput.value = newRelease.toFixed(2);
        this.updateEnvGraph();
      });
      this.updateParameter('sustain', newSustain, () => {
        this.pSustain.slider.value = this.valueToSlider(newSustain, this.sustainRangeArray, this.sustainValueArray);
        this.pSustain.valueInput.value = newSustain.toFixed(2);
        this.updateEnvGraph();
      });
    }
  }
    
  setupEventListeners() {
    super.setupEventListeners();

    this.setupSliderListener(
      this.pAttack.slider,
      this.pAttack.valueInput,
      'attack',
      's',
      () => this.updateEnvGraph(),
      this.attackRangeArray,
      this.attackValueArray
    );

    this.setupSliderListener(
      this.pDecay.slider,
      this.pDecay.valueInput,
      'decay',
      's',
      () => this.updateEnvGraph(),
      this.decayRangeArray,
      this.decayValueArray
    );

    this.setupSliderListener(
      this.pSustain.slider,
      this.pSustain.valueInput,
      'sustain',
      '',
      () => this.updateEnvGraph(),
      this.sustainRangeArray,
      this.sustainValueArray
    );

    this.setupSliderListener(
      this.pRelease.slider,
      this.pRelease.valueInput,
      'release',
      's',
      () => this.updateEnvGraph(),
      this.releaseRangeArray,
      this.releaseValueArray
    );
  }

  destroyAudio() {
    if (this.node) {
      this.node.disconnect();
    }
    super.destroyAudio();
  }

  updateToMinimize(shouldMinimize){
    this.svg.setAttribute('width', shouldMinimize ? this.graphWidthMin : this.graphWidthNrm );
    this.svg.setAttribute('height', shouldMinimize ? this.graphHeightMin : this.graphHeightNrm);
    this.updateEnvGraph();
    super.updateToMinimize(shouldMinimize);
  }
  
  serialize() {
    return {
      ...super.serialize(),
      attack: this.attack,
      decay: this.decay,
      sustain: this.sustain,
      release: this.release
    };
  }
}

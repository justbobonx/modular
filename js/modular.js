/*
  js/modular.js

  Entry point: adding/updating/deleting modules, audio context setup, title colors and init().
*/

function addModule(type, savedData = {}, buttonAdd = null) {
  const id = savedData.id !== undefined ? savedData.id : nextModuleId++;      
  let posX = savedData.posX !== undefined ? savedData.posX : 0;
  let posY = savedData.posY !== undefined ? savedData.posY : 0;
  const moduleType = moduleTypes.find(mt => mt.type === type);

  if (buttonAdd) {
    const gridRect = gridContainer.getBoundingClientRect();
    posX = buttonAdd.clientX - gridRect.left - 140;
    posY = buttonAdd.clientY - gridRect.top - 20;
  }
  
  const ModuleClass = moduleType.classConstructor;
  const module = new ModuleClass(id, posX, posY, moduleType.baseHue, moduleType.saturation, savedData);

  modulesContainer.appendChild(module.div);
  modules.push(module);  

  module.firstPlace = buttonAdd!=null;
  
  if (module.firstPlace) {
    module.div.classList.add('dragging');
    movingModule=module;
    module.firstPlace=true;
    module.dragstartX = 140;
    module.dragstartY = 20;
  }  

  updateModulePosition(module,!module.firstPlace);
  
  if (audioCtx && audioCtx.state === 'running') {
    module.initializeAudio(audioCtx);  
  }
}

function updateModule(idOrModule) {
  let module;
  if (typeof idOrModule === 'string') {
    const moduleId = idOrModule.split(':')[0];
    module = modules.find(mod => mod.id === parseInt(moduleId));
  } else {
    module = idOrModule;
  }

  if (module) {
    module.connectNodes(connections, modules);
    module.updateUI();
  }
}

function updateModulePosition(module,updateGridContainer=true) {
  module.div.style.left = `${module.posX}px`;
  module.div.style.top = `${module.posY}px`;
  module.div.style.zIndex = module.zIndex;
  redrawConnectionLines();
  if( updateGridContainer ){
    updateGridContainerSize();
  }
}

function deleteModule(id) {
  const module = modules.find(mod => mod.id === id);
  if (!module) return;

  module.destroy();
  modules = modules.filter(mod => mod.id !== id);
  
  // remove any mutes
  const moduleMutePrefix = `${id}:`;
  for (let i = mutes.length - 1; i >= 0; i--) {
    if (mutes[i].startsWith(moduleMutePrefix)) {
      mutes.splice(i, 1);
    }
  }
  
  const modulesToUpdate = new Set();
  for (const [sourceId, destinations] of connections.entries()) {
    const sourceModuleId = parseInt(sourceId.split(':')[0]);
    if (sourceModuleId === id) {
      // the modules this deleted module fed lose those inputs
      destinations.forEach(dest => {
        modulesToUpdate.add(parseInt(dest.split(':')[0]));
      });
      connections.delete(sourceId);
    } else {
      const filteredDestinations = destinations.filter(dest => !dest.startsWith(`${id}:`));
      if (filteredDestinations.length !== destinations.length) {
        modulesToUpdate.add(sourceModuleId);
        if (filteredDestinations.length === 0) {
          connections.delete(sourceId);
        } else {
          connections.set(sourceId, filteredDestinations);
        }
      }
    }
    destinations.forEach(dest => {
      const targetModuleId = parseInt(dest.split(':')[0]);
      if (targetModuleId === id) {
        modulesToUpdate.add(sourceModuleId);
      }
    });
  }

  modulesToUpdate.forEach(moduleId => updateModule(moduleId.toString()));

  redrawConnectionLines();
  updateGridContainerSize();
  saveSettings();
}

window.initializeAudioContext = async function() {
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  await audioCtx.audioWorklet.addModule('./Modular-AdsrNode.js');
  modules.forEach(module => module.initializeAudio(audioCtx));
  modules.forEach(module => updateModule(module));
  
  //window.smallAudioTime = 720 / audioCtx.sampleRate; 
  window.smallAudioTime = 16 / audioCtx.sampleRate; 
}

const nonMemoModuleTypes = moduleTypes.filter(mt => mt.type !== 'memo');
const availableHues = nonMemoModuleTypes.map(mt => mt.baseHue);

const larPart = document.getElementById('lar-part');
const uPart = document.getElementById('u-part');
const modPart = document.getElementById('mod-part');
  
setRandomTitleColors = function() {  
  const larHue = larPart.dataset.hue;
  const uHue = uPart.dataset.hue;
  const modHue = modPart.dataset.hue;
  const workHue = workNameInput.dataset.hue;
  const currentHues = [uHue, modHue, larHue, workHue].filter(h => h);
  const remainingHues = availableHues.filter(hue => !currentHues.includes(hue.toString()));
  const newHue = remainingHues[Math.floor(Math.random() * remainingHues.length)];

  workNameInput.style.color = larHue ? `hsl(${larHue}, 60%, 50%)` : '';
  workNameInput.dataset.hue = larHue;
  larPart.style.color = uHue ? `hsl(${uHue}, 60%, 50%)` : '';
  larPart.style.textShadow = `0px 0px 4px hsla(${uHue}, 60%, 70%, .9)`;
  larPart.dataset.hue = uHue;
  uPart.style.color = modHue ? `hsl(${modHue}, 60%, 50%)` : '';
  uPart.style.textShadow = `0px 0px 4px hsla(${modHue}, 60%, 70%, .9)`;
  uPart.dataset.hue = modHue;
  modPart.style.color = `hsl(${newHue}, 60%, 50%)`;
  modPart.style.textShadow = `0px 0px 4px hsla(${newHue}, 60%, 70%, .9)`;
  modPart.dataset.hue = newHue;  
}
resetTitleColors = function() {
  workNameInput.style.color = `#cc9933`;
  larPart.style.color = ``;
  larPart.style.textShadow = ``;
  uPart.style.color = ``;
  uPart.style.textShadow = ``;
  modPart.style.color = ``;
  modPart.style.textShadow = ``;
}

function init(){    
  createModuleButtons();
  initializeWorkControls();
  loadWorkFromUrl(); // Check for URL work first
  setTimeout(() => {
    loadSettings();
  },100); 

  const nonInteractiveKeys = ['Control', 'Shift', 'Alt', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock','OS', 'ContextMenu', 'Pause', 'Break', 'PrintScreen'];

  
  window.startAudio = (e) => {
    if (nonInteractiveKeys.includes(e.key)) {  return;  }
    for(let i=0;i<4;i++){  setRandomTitleColors();  }    
    e.stopPropagation();
    startButton.dispatchEvent(new Event('mousedown', { bubbles: true, cancelable: true }));
    
    document.removeEventListener('mousedown', startAudio);
    document.removeEventListener('keydown', startAudio);
    document.removeEventListener('touchstart', startAudio);
  };
  resetTitleColors();
  
  document.addEventListener('mousedown', startAudio);
  document.addEventListener('keydown', startAudio);
  document.addEventListener('touchstart', startAudio);  
}  init();

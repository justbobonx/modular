/*
  js/storage.js

  Works list, saving/loading settings, file import/export and URL sharing.
*/

function getWorkList(clean) {
  let works = JSON.parse(localStorage.getItem('madulor_works') || '[]');      
  if(clean){
    works = works.filter(work => localStorage.getItem(`madulor_${work}`) !== null);
    localStorage.setItem('madulor_works', JSON.stringify(works));
  }
  return works;
}

function updateWorkSelect() {
  works = getWorkList();
  workSelect.innerHTML = '';
  
  let option = document.createElement('option');
  option.value = 'load';
  option.textContent = 'Load';
  workSelect.appendChild(option);

  works.forEach(work => {
    option = document.createElement('option');
    option.value = work;
    option.textContent = work;
    if (work === currentWorkName) option.selected = true;
    workSelect.appendChild(option);
  });
  workSelect.value = 'load';
}

function updateWorkName(newName) {
  let works = getWorkList();
  if (works.includes(newName)) {        
    workNameInput.value = currentWorkName;
    return;
  }

  works = works.map(w => w === currentWorkName ? newName : w);
  localStorage.setItem('madulor_works', JSON.stringify(works));

  const workData = localStorage.getItem(`madulor_${currentWorkName}`);
  if (workData) {
    localStorage.setItem(`madulor_${newName}`, workData);
    localStorage.removeItem(`madulor_${currentWorkName}`);
  }

  currentWorkName = newName;
  workNameInput.value = currentWorkName;
  localStorage.setItem('madulor_current_work', currentWorkName);
  updateWorkSelect();  
  saveSettings();
}

function createNewWork() {
  let works = JSON.parse(localStorage.getItem('madulor_works') || '[]');
  let newName = 'ProJek ' + (works.length + 1);
  let counter = 1;
  while (works.includes(newName)) {
    newName = 'ProJek ' + (works.length + 1 + counter);
    counter++;
  }
  
  works.unshift(newName);
  localStorage.setItem('madulor_works', JSON.stringify(works));
  localStorage.setItem('madulor_current_work', newName);
  
  currentWorkName = newName;
  workNameInput.value = currentWorkName;
  updateWorkSelect();

  modules.forEach(module => module.destroy());
  modules = [];
  connections.clear();
  nextModuleId = 0;
  document.documentElement.dataset.moduleIndex = '0';
  modulesContainer.innerHTML = '';
  connectionLines.innerHTML = '';

  saveSettings();
  loadSettings();
}

function loadWork(workName) {
  modules.forEach(module => module.destroy());
  modules = [];
  connections.clear();
  modulesContainer.innerHTML = '';
  connectionLines.innerHTML = '';

  currentWorkName = workName;
  workNameInput.value = currentWorkName;
  workSelect.value = currentWorkName;
  localStorage.setItem('madulor_current_work', currentWorkName);
  
  works = getWorkList('clean'); //will delete blank project we switched from
  //move to front;
  works = [workName, ...works.filter(w => w !== workName)];
  localStorage.setItem('madulor_works', JSON.stringify(works));
  updateWorkSelect();      
  
  loadSettings();
  
  setRandomTitleColors();

  if (audioCtx && audioCtx.state === 'running') {
    modules.forEach(module => module.initializeAudio(audioCtx));
    modules.forEach(module => updateModule(module));        
  }
}

function loadWorkFromUrl() {
  const urlParams = new URLSearchParams(window.location.search);
  const workData = urlParams.get('work');
  if (workData) {
    try {
      const decodedData = decodeURIComponent(workData);
      const work = JSON.parse(decodedData);
      //save as a new item
      let works = getWorkList();
      let newName = work.name;
      let counter = 1;
      while (works.includes(newName)) {
        newName = `${work.name} (${counter})`;
        counter++;
      }
      work.name = newName;
      localStorage.setItem(`madulor_${work.name}`, JSON.stringify(work));
      works.unshift(newName);
      //add to ours and set as current so it will load
      localStorage.setItem('madulor_works', JSON.stringify(works));
      localStorage.setItem('madulor_current_work', work.name);
      // Clear the work parameter and reload the page
      const newUrl = window.location.pathname;
      window.location.replace(newUrl);
    } catch (error) {
      console.error('Error loading work from URL:', error);
    }
  }
}

function shareWork() {
  const workData = localStorage.getItem(`madulor_${currentWorkName}`);
  if (!workData) return;
  const work = JSON.parse(workData);
  work.name = currentWorkName; // Ensure name is included
  const workJson = JSON.stringify(work);
  const encodedWork = encodeURIComponent(workJson);
  const shareUrl = `${window.location.origin}${window.location.pathname}?work=${encodedWork}`;
  
  navigator.clipboard.writeText(shareUrl).then(() => {
    const shareButton = document.getElementById('shareButton');
    if (!shareButton) return;
    const oLabel = shareButton.innerHTML;
    shareButton.innerHTML = 'Shared Link Copied to Clipboard';
    shareButton.classList.add('copied');
    setTimeout(() => {
      shareButton.innerHTML = oLabel;
      shareButton.classList.remove('copied');
    }, 1500);
  }).catch(err => {
    console.error('Failed to copy to clipboard:', err);
  });
}

function deleteWork() {
  localStorage.removeItem(`madulor_${currentWorkName}`);
  
  getWorkList('clean');
  updateWorkSelect();
  
  if (works.length > 0) {
    loadWork(works[0]);
  } else {
    createNewWork();
  }

  deleteWorkButton.textContent = 'Delete';
  deleteWorkButton.classList.remove('confirm');
}

function saveSettings() {
  if(loading){  return;  }
  if (modules.length === 0 || (modules.length === 1 && modules[0].modType ==='masterout')) {
    return;
  }

  const moduleSettings = modules.map(mod => mod.serialize());
  
  const work = {
    name: currentWorkName,
    modules: moduleSettings,
    connections: Object.fromEntries(connections),
    mutes: mutes
  };
  
  localStorage.setItem(`madulor_${currentWorkName}`, JSON.stringify(work));
}

window.loading=false;
function loadSettings() {
  loading=true;
  const work = JSON.parse(localStorage.getItem(`madulor_${currentWorkName}`) || '{}');
  
  const savedModules = work.modules || [];
  let savedConnections = work.connections || Object.fromEntries(new Map());        
  const savedMutes = work.mutes || [];
  
  let maxIndex = parseInt(document.documentElement.dataset.moduleIndex) || 0;
  
  savedModules.forEach(mod => {
    //const modType = mod.modType!=undefined ? mod.modType : mod.type;    
    addModule(mod.modType, mod);
    maxIndex = Math.max(maxIndex, mod.id);
  });
  document.documentElement.dataset.moduleIndex = maxIndex;
  nextModuleId = maxIndex + 1;
  
  this.updateZIndex();
  
  // Convert old id:param connections to id:param:sum
  const updatedConnections = {};
  for (const [sourceId, destinations] of Object.entries(savedConnections)) {
    updatedConnections[sourceId] = destinations.map(dest =>
      dest.includes(':sum') || dest.includes(':mod') ? dest : `${dest}:sum`
    );
  }
  savedConnections = updatedConnections;

  for (const [sourceId, destinations] of Object.entries(savedConnections)) {
    connections.set(sourceId, destinations);        
  }
  
  mutes.length = 0;
  mutes.push(...savedMutes);

  if (modules.length === 0) {    
    addModule('masterout', { posX: minGridAreaWidth - 285, posY: 30 });  
  }
  
  // make sure the next added module gets a fresh id (e.g. after a fresh
  // project created Master Out, or when loadSettings runs more than once)
  modules.forEach(module => {
    nextModuleId = Math.max(nextModuleId, module.id + 1);
  });

  modules.forEach(module =>  module.updateUI());
  
  updateGridContainerSize('andPosition');    
  redrawConnectionLines();
  
  loading=false;
}

function importFromFile() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json';
  input.onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = JSON.parse(event.target.result);
        if (Array.isArray(data)) {
          // Importing multiple works
          data.forEach(work => {
            if (work.name && !getWorkList().includes(work.name)) {
              localStorage.setItem(`madulor_${work.name}`, JSON.stringify(work));
              let works = getWorkList();
              works.push(work.name);
              localStorage.setItem('madulor_works', JSON.stringify(works));
            }
          });
        } else if (data.name) {
          // Importing single work
          if (!getWorkList().includes(data.name)) {
            localStorage.setItem(`madulor_${data.name}`, JSON.stringify(data));
            let works = getWorkList();
            works.push(data.name);
            localStorage.setItem('madulor_works', JSON.stringify(works));
            loadWork(data.name);
          }
        }
        updateWorkSelect();
      } catch (error) {
        console.error('Error importing file:', error);
      }
    };
    reader.readAsText(file);
  };
  input.click();
}

function saveToFile() {
  const workData = localStorage.getItem(`madulor_${currentWorkName}`);
  if (!workData) return;
  const work = JSON.parse(workData);
  const blob = new Blob([JSON.stringify(work, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${currentWorkName}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function saveAllToFile() {
  const works = getWorkList().map(name => {
    const workData = localStorage.getItem(`madulor_${name}`);
    if (workData) {
      const work = JSON.parse(workData);
      return work;
    }
    return null;
  }).filter(work => work !== null);
  
  const now = new Date();
  const formattedDate = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`;
  const blob = new Blob([JSON.stringify(works, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `all_works_${formattedDate}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

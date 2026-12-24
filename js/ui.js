/*
  js/ui.js

  Workspace UI: pan/zoom, work controls, add-module buttons, header drag, WebAudio start button and interface toggle.
*/

function setupPanAndZoom() {
  let isPanning = false;
  let panStartX = 0;
  let panStartY = 0;
  let panStartLeft = 0;
  let panStartTop = 0;

  // Ensure gridContainer has initial position values
  if (!gridContainer.style.left) gridContainer.style.left = '0px';
  if (!gridContainer.style.top) gridContainer.style.top = '46px'; // Match CSS

  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || (e.target !== gridContainer && e.target !== document.documentElement ) ) {
      return;
    }
    e.preventDefault();
    isPanning = true;
    panStartX = e.clientX;
    panStartY = e.clientY;
    panStartLeft = parseFloat(gridContainer.style.left) || 0;
    panStartTop = parseFloat(gridContainer.style.top) || 46; // Default to CSS value
  });

  document.addEventListener('mousemove', (e) => {
    if (!isPanning) return;
    e.preventDefault();
    const deltaX = e.clientX - panStartX;
    const deltaY = e.clientY - panStartY;

    // Update gridContainer position without boundaries
    gridContainer.style.left = `${panStartLeft + deltaX}px`;
    gridContainer.style.top = `${panStartTop + deltaY}px`;

    // Redraw connection lines to reflect new position
    scheduleRedraw();
  });

  document.addEventListener('mouseup', () => {
    if (isPanning) {
      isPanning = false;
    }
  });

  document.addEventListener('mouseleave', () => {
    if (isPanning) {
      isPanning = false;
    }
  });

  // Throttle redraws for performance
  let redrawScheduled = false;
  function scheduleRedraw() {
    if (!redrawScheduled) {
      redrawScheduled = true;
      requestAnimationFrame(() => {
        redrawConnectionLines();
        redrawScheduled = false;
      });
    }
  }

  // Update grid container size to encompass all modules
  window.updateGridContainerSize = function ( andPosition=false ) {
    const nonMemoModules = modules.filter(module => module.modType !== 'memo');
    if (nonMemoModules.length === 0) {
      gridContainer.style.width = '100%';
      gridContainer.style.height = 'calc(100vh - 140px)';
      return;
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    nonMemoModules.forEach((module) => {
      const rect = module.div.getBoundingClientRect();
      minX = Math.min(minX, module.posX);
      maxX = Math.max(maxX, module.posX + rect.width);
      minY = Math.min(minY, module.posY);
      maxY = Math.max(maxY, module.posY + rect.height);
    });
    
    const padding=40;
    
    let contentWidth = Math.max(maxX - minX + padding, minGridAreaWidth);
    let contentHeight = Math.max(maxY - minY + padding, minGridAreaHeight);
    
    // check and reposition for negative or large gaps
    //   this actually changes module positions and resaves
    //   so we don't want to do it while loading
    if( !loading )
    {    
      let offsetX = 0;
      let offsetY = 0;
      if (minX < padding) {
        offsetX = padding-minX;
      }
      if (minY < padding) {
        offsetY = padding-minY;
      }
      if (minX > padding && maxX>minGridAreaWidth ) {
         offsetX = Math.max( padding-minX, minGridAreaWidth-maxX );
      }
      if (minY > padding && maxY>minGridAreaHeight ) {
        offsetY =Math.max(  padding-minY,  minGridAreaHeight-maxY );
      }

      if (offsetX != 0 || offsetY != 0) {
        modules.forEach((module) => {
          module.posX += offsetX;
          module.posY += offsetY;
          module.div.style.left = `${module.posX}px`;
          module.div.style.top = `${module.posY}px`;
        });
        const currentLeft = parseFloat(gridContainer.style.left) || 0;
        const currentTop = parseFloat(gridContainer.style.top) || 46;
        gridContainer.style.left = `${currentLeft - offsetX}px`;
        gridContainer.style.top = `${currentTop - offsetY}px`;
        
        redrawConnectionLines();
        saveSettings();
      }
    }
    minX = 0;
    maxX = -Infinity;
    minY = 0;
    maxY = -Infinity;
    
    nonMemoModules.forEach((module) => {
      const rect = module.div.getBoundingClientRect();
      minX = Math.min(minX, module.posX);
      maxX = Math.max(maxX, module.posX + rect.width);
      minY = Math.min(minY, module.posY);
      maxY = Math.max(maxY, module.posY + rect.height);
    });
    
    contentWidth = Math.max(maxX - minX + padding, minGridAreaWidth);
    contentHeight = Math.max(maxY - minY + padding, minGridAreaHeight);

    gridContainer.style.width = `${contentWidth}px`;
    gridContainer.style.height = `${contentHeight}px`;
    
    // Set gridContainer size and get content bounds
    if (andPosition) {
      const viewportWidth = window.innerWidth - 80;
      const viewportHeight = window.innerHeight - 86 - 40;

      if (contentWidth <= viewportWidth) {
          const centerX = (window.innerWidth - contentWidth) / 2;
          gridContainer.style.left = `${centerX}px`;
      } else {
          gridContainer.style.left = `${40 - minX}px`;
      }
      
      if (contentHeight <= viewportHeight) {
          const centerY = (window.innerHeight - contentHeight) / 2.5;
          gridContainer.style.top = `${centerY}px`;
      } else {       
          gridContainer.style.top = `${86 - minY}px`;
      }
    }
  }
  
  const headerContainer = document.querySelector('.header-container');
  const controlsContainer = document.querySelector('.controls-container');
  const addModuleContainer = document.querySelector('.add-module-container');

  let buttonZoom = localStorage.getItem('madulor_buttonZoom') || 1;
  let lastZoom = null;
  let isShifted=false;
  
  function updateZoom() {
    
    const zoomLevel = window.devicePixelRatio * (window.visualViewport?.scale || 1);
    if( lastZoom && isShifted ){
      buttonZoom *= zoomLevel/lastZoom;
      localStorage.setItem('madulor_buttonZoom', buttonZoom);
    }
    const inverseZoom = buttonZoom / zoomLevel;
    
    lastZoom = zoomLevel;
    
    headerContainer.style.transform = `scale(${inverseZoom})`;
    controlsContainer.style.transform = `scale(${inverseZoom})`;
    addModuleContainer.style.transform = `translateX(-50%) scale(${inverseZoom})`;       
  }

  window.addEventListener('keydown', (event) => {
    isShifted = event.shiftKey;
  });

  window.addEventListener('keyup', (event) => {
    isShifted = event.shiftKey;
  });
  
  window.addEventListener('resize', updateZoom);
  
  window.addEventListener('scroll', updateZoom);
  
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', updateZoom);
  }
  
  updateZoom();
} setupPanAndZoom();

function initializeWorkControls() {
  const works = getWorkList('clean');
  if (works.length==0) {
    createNewWork();
  }

  updateWorkSelect();
  
  const fileSelect = document.getElementById('fileSelect');

  fileSelect.addEventListener('change', () => {
    const selectedOption = fileSelect.value;
    fileSelect.value = 'file'; // Reset to default
    if (selectedOption === 'import') {
      importFromFile();
    } else if (selectedOption === 'save') {
      saveToFile();
    } else if (selectedOption === 'saveAll') {
      saveAllToFile();
    }
  });

  workNameInput.value = currentWorkName;

  workNameInput.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      const newName = workNameInput.value.trim();
      if (newName && newName !== currentWorkName) {
        updateWorkName(newName);
      }
      workNameInput.blur();
    }
  });

  workSelect.addEventListener('change', () => {
    const selectedWork = workSelect.value;
    if (selectedWork !== 'load') {
      loadWork(selectedWork);
    }
    workSelect.value = 'load';
  });

  newWorkButton.addEventListener('click', () => {
    createNewWork();
  });
  
  deleteWorkButton.addEventListener('click', () => {
    if (deleteWorkButton.textContent === 'Delete') {
      deleteWorkButton.textContent = 'Are you sure?';
      deleteWorkButton.classList.add('confirm');
    } else {
      deleteWork();
    }
  });

  deleteWorkButton.addEventListener('mouseleave', () => {
    if (deleteWorkButton.textContent === 'Are you sure?') {
      deleteWorkButton.textContent = 'Delete';
      deleteWorkButton.classList.remove('confirm');
    }
  });

  const shareButton = document.createElement('button');
  shareButton.id = 'shareButton';
  shareButton.innerHTML = 'Share <i class="material-icons">arrow_outward</i>';
  shareButton.className = 'control-button';
  document.querySelector('.work-controls').appendChild(shareButton);
  shareButton.addEventListener('click', shareWork);  
  
  const exportSoundButton = document.createElement('button');
  exportSoundButton.id = 'exportSoundButton';
  exportSoundButton.innerHTML = 'Sound > JS';
  exportSoundButton.className = 'control-button';
  document.querySelector('.work-controls').appendChild(exportSoundButton);
  exportSoundButton.addEventListener('click', exportSound);  
  
  const minAllButton = document.getElementById('minAllButton');
  minAllButton.addEventListener('click', () => {
    allMinimized = !allMinimized;
    minAllButton.innerHTML = `<i class="material-icons">${allMinimized ? 'keyboard_arrow_up' : 'keyboard_arrow_down'}</i> All`;
    minAllButton.classList.toggle('minimized', allMinimized);
    modules.forEach(module => module.toggleMinimize(module.isMinimized));
    saveSettings();
  });
  
  const spreadOutButton = document.getElementById('spreadOutButton');
  spreadOutButton.addEventListener('click', (e) => { spreadOutModules(e.shiftKey ? 50 : 10);  });
  const gatherInButton = document.getElementById('gatherInButton');
  gatherInButton.addEventListener('click', gatherInModules );
  const pullConsButton = document.getElementById('pullConsButton');
  pullConsButton.addEventListener('click', pullConnectedModules );
  const sortFlowButton = document.getElementById('sortFlowButton');
  sortFlowButton.addEventListener('click', sortFlowModules );

  const workflowXWeights = {
    'keyboard': -1,
    'sequencer': -1,
    'cv': -1,
    'adsr': -0.75,
    'router': 0,
    'oscillator': -0.5,
    'whitenoise': -0.5,    
    'memo': 0,
    'gain': 0,
    'filter': 0.5,
    'distortion': 0.5,
    'visualizer': .9,
    'masterout': 1
  };
  
  function makeModuleRect(module) {
    const rect = module.div.getBoundingClientRect();
    return {
      left: module.posX,
      right: module.posX + rect.width,
      top: module.posY,
      bottom: module.posY + rect.height,
      width: rect.width,
      height: rect.height,
      centerX: module.posX + rect.width / 2,
      centerY: module.posY + rect.height / 2
    };
  }

  function getWeightedCenter(modules) {
    const aspectRatio = window.innerWidth / window.innerHeight;

    // First pass: calculate unweighted center
    let sumX = 0;
    let sumY = 0;
    const count = modules.length;

    modules.forEach(module => {
      const rect = makeModuleRect(module);
      sumX += rect.centerX;
      sumY += rect.centerY;
    });

    const unweightedCenter = {
      x: count ? sumX / count : 0,
      y: count ? sumY / count : 0
    };

    // Second pass: calculate weighted center using distance from unweighted center
    let totalWeight = 0;
    let weightedSumX = 0;
    let weightedSumY = 0;

    modules.forEach(module => {
      const rect = makeModuleRect(module);
      const dist = Math.hypot(
        (rect.centerX - unweightedCenter.x) * aspectRatio,
        rect.centerY - unweightedCenter.y
      );
      const weight = dist || 1; // Avoid division by zero
      weightedSumX += rect.centerX * weight;
      weightedSumY += rect.centerY * weight;
      totalWeight += weight;
    });

    return {
      x: totalWeight ? weightedSumX / totalWeight : 0,
      y: totalWeight ? weightedSumY / totalWeight : 0
    };
  }

  function spreadOutModules(padding=10) {
    const aspectRatio = window.innerWidth / window.innerHeight;
    let hasCollisions = true;
    let iteration = 0;
    const pushDistance = 20;
    const maxIterations = 20;

    function pushModuleOutward(module, center, pushDistance) {
      const rect = makeModuleRect(module);
      const dx = (rect.centerX - center.x) * aspectRatio;
      const dy = rect.centerY - center.y;
      const magnitude = Math.hypot(dx, dy) || 1;

      module.posX += (dx / magnitude) * pushDistance / aspectRatio;
      module.posY += (dy / magnitude) * pushDistance;
      updateModulePosition(module, false);
      return makeModuleRect(module); // Return updated rect
    }
    
    const center = getWeightedCenter(modules);

    while (hasCollisions && iteration < maxIterations) {
      hasCollisions = false;

      // Sort modules by distance from weighted center (farthest first)
      const sortedModules = modules.map(module => {
        const rect = makeModuleRect(module);
        const dist = Math.hypot(
          (rect.centerX - center.x) * aspectRatio,
          rect.centerY - center.y
        );
        return { module, dist, rect };
      }).sort((a, b) => b.dist - a.dist);

      // Loop through modules
      for (let i = 0; i < sortedModules.length; i++) {
        const { module: moduleA, rect: rectA } = sortedModules[i];
        for (let j = i + 1; j < sortedModules.length; j++) {
          const { module: moduleB, rect: rectB } = sortedModules[j];
          if (rectRectOverlap(rectA, rectB, padding)) {
            hasCollisions = true;            
            // Push moduleA outward
            sortedModules[i].rect = pushModuleOutward(moduleA, center, pushDistance);
          }
        }
      }       
      
      iteration++;
    }

    // If no collisions in first iteration, apply a single outward push to all modules
    if (iteration === 1 && !hasCollisions) {
      modules.forEach(module => {
        pushModuleOutward(module, center, pushDistance);
      });
    }

    updateGridContainerSize();
    saveSettings();
  }

  function gatherInModules() {
  const aspectRatio = window.innerWidth / window.innerHeight;
  let canMoveCloser = true;
  let iteration = 0;
  const maxIterations = 5;
  const moveDistance = 20; // Fixed move distance per iteration

  while (canMoveCloser && iteration < maxIterations) {
    canMoveCloser = false;
    const center = getWeightedCenter(modules);

    // Sort modules by distance from weighted center (closest first)
    const sortedModules = modules.map(module => {
      const rect = makeModuleRect(module);
      const dist = Math.hypot(
        (rect.centerX - center.x) * aspectRatio,
        rect.centerY - center.y
      );
      return { module, dist, rect };
    }).sort((a, b) => a.dist - b.dist);

    // Loop through modules, starting with closest
    for (let i = 0; i < sortedModules.length; i++) {
      const { module: moduleA, rect: rectA } = sortedModules[i];

      // Calculate move toward center
      const dx = center.x - rectA.centerX;
      const dy = center.y - rectA.centerY;
      const magnitude = Math.hypot(dx * aspectRatio, dy) || 1;

      // Normalize direction and apply move distance
      const moveX = (dx / magnitude) * moveDistance;
      const moveY = (dy / magnitude) * moveDistance;

      // Reuse test rectangle
      const testRect = {
        left: moduleA.posX,
        right: moduleA.posX + rectA.width,
        top: moduleA.posY,
        bottom: moduleA.posY + rectA.height,
        width: rectA.width,
        height: rectA.height,
        centerX: rectA.centerX,
        centerY: rectA.centerY
      };

      // Test X-only move
      testRect.left = moduleA.posX + moveX / aspectRatio;
      testRect.right = testRect.left + rectA.width;
      testRect.centerX = rectA.centerX + moveX;

      let xHasCollision = false;
      for (let j = 0; j < sortedModules.length; j++) {
        if (i === j) continue;
        const { rect: rectB } = sortedModules[j];
        if (rectRectOverlap(testRect, rectB, 10)) {
          xHasCollision = true;
          break;
        }
      }

      // Reset and test Y-only move
      testRect.left = moduleA.posX;
      testRect.right = moduleA.posX + rectA.width;
      testRect.centerX = rectA.centerX;
      testRect.top = moduleA.posY + moveY;
      testRect.bottom = testRect.top + rectA.height;
      testRect.centerY = rectA.centerY + moveY;

      let yHasCollision = false;
      for (let j = 0; j < sortedModules.length; j++) {
        if (i === j) continue;
        const { rect: rectB } = sortedModules[j];
        if (rectRectOverlap(testRect, rectB, 10)) {
          yHasCollision = true;
          break;
        }
      }

      // Apply moves where possible
      let moved = false;
      if (!xHasCollision) {
        moduleA.posX += moveX / aspectRatio;
        moved = true;
      }
      if (!yHasCollision) {
        moduleA.posY += moveY;
        moved = true;
      }

      if (moved) {
        canMoveCloser = true;
        updateModulePosition(moduleA, false);
        // Update rectA for subsequent collision checks
        sortedModules[i].rect = makeModuleRect(moduleA);
      }
    }

    iteration++;
  }

  updateGridContainerSize();
  saveSettings();
}

  function pullConnectedModules() {
      const aspectRatio = window.innerWidth / window.innerHeight;
      let hasMoved = true;
      let iteration = 0;
      const maxIterations = 10;
      const pullDistance = 20; // Total distance to close per pair
      const halfPullDistance = pullDistance / 2; // Used for Y and default X
      const minDistance = 20; // Minimum desired distance between connected modules

      while (hasMoved && iteration < maxIterations) {
        hasMoved = false;

        // Collect all connected module pairs
        const pairs = [];
        for (const [sourceId, destinations] of connections.entries()) {
          const sourceModuleId = parseInt(sourceId.split(':')[0]);
          const sourceModule = modules.find(mod => mod.id === sourceModuleId);
          if (!sourceModule) continue;

          destinations.forEach(destination => {
            const targetModuleId = parseInt(destination.split(':')[0]);
            const targetModule = modules.find(mod => mod.id === targetModuleId);
            if (targetModule && sourceModule !== targetModule) {
              pairs.push({ source: sourceModule, target: targetModule });
            }
          });
        }

        // Process each pair to pull modules closer
        for (const { source, target } of pairs) {
          const sourceRect = makeModuleRect(source);
          const targetRect = makeModuleRect(target);

          // Calculate distance and direction
          const dx = targetRect.centerX - sourceRect.centerX;
          const dy = targetRect.centerY - sourceRect.centerY;
          const distance = Math.hypot(dx * aspectRatio, dy);
          if (distance < minDistance) continue; // Skip if already close enough

          const magnitude = distance || 1;
          const moveX = (dx / magnitude) * pullDistance;
          const moveY = (dy / magnitude) * pullDistance;

          // Weight X pull based on workflowXWeights
          const weightDiff = (workflowXWeights[source.modType] || 0) - (workflowXWeights[target.modType] || 0);
          let sourceXRatio = 0.5; // Default: split X evenly
          if (weightDiff !== 0) {
            // Map weightDiff (-2 to 2) to sourceXRatio (0 to 1)
            // Negative weightDiff: source is more left, moves less
            // Positive weightDiff: target is more left, source moves more
            sourceXRatio = clamp(0.5 + weightDiff / 4, 0, 1);
          }
          const targetXRatio = 1 - sourceXRatio;

          // Calculate new positions
          const newSourcePosX = source.posX + (moveX * sourceXRatio) / aspectRatio;
          const newSourcePosY = source.posY + moveY * 0.5; // Even Y split
          const newTargetPosX = target.posX - (moveX * targetXRatio) / aspectRatio;
          const newTargetPosY = target.posY - moveY * 0.5; // Even Y split

          const newSourceRect = {
            left: newSourcePosX,
            right: newSourcePosX + sourceRect.width,
            top: newSourcePosY,
            bottom: newSourcePosY + sourceRect.height,
            width: sourceRect.width,
            height: sourceRect.height,
            centerX: newSourcePosX + sourceRect.width / 2,
            centerY: newSourcePosY + sourceRect.height / 2
          };

          const newTargetRect = {
            left: newTargetPosX,
            right: newTargetPosX + targetRect.width,
            top: newTargetPosY,
            bottom: newTargetPosY + targetRect.height,
            width: targetRect.width,
            height: targetRect.height,
            centerX: newTargetPosX + targetRect.width / 2,
            centerY: newTargetPosY + targetRect.height / 2
          };

          // Only check collision between source and target
          if (!rectRectOverlap(newSourceRect, newTargetRect, 10)) {
            source.posX = newSourcePosX;
            source.posY = newSourcePosY;
            target.posX = newTargetPosX;
            target.posY = newTargetPosY;
            updateModulePosition(source, false);
            updateModulePosition(target, false);
            hasMoved = true;
          }
        }

        iteration++;
      }

      updateGridContainerSize();
      saveSettings();
    }

  function sortFlowModules() {
    const aspectRatio = window.innerWidth / window.innerHeight;
    const moveDistance = 20; // Fixed nudge distance

    // Calculate current X extent based on module centers
    let minX = Infinity;
    let maxX = -Infinity;
    const moduleData = modules.map(module => {
      const rect = makeModuleRect(module);
      minX = Math.min(minX, rect.centerX);
      maxX = Math.max(maxX, rect.centerX);
      return { module, rect };
    });

    if (moduleData.length === 0) return;

    const extentWidth = maxX - minX;
    if (extentWidth === 0) return; // Avoid division by zero

    // Map workflowXWeights (-1 to 1) to X positions within [minX, maxX]
    const weightRange = 2; // From -1 to 1
    const weightToX = weight => {
      // Normalize weight from [-1, 1] to [0, 1], then scale to [minX, maxX]
      const normalized = (weight + 1) / weightRange;
      return minX + normalized * extentWidth;
    };

    // Nudge each module towards its target X based on workflowXWeights
    moduleData.forEach(({ module, rect }) => {
      const weight = workflowXWeights[module.modType] || 0;
      const targetX = weightToX(weight);
      const currentCenterX = rect.centerX;
      const dx = targetX - currentCenterX;

      // Calculate nudge direction and distance
      const magnitude = Math.abs(dx) || 1;
      const nudgeX = (dx / magnitude) * moveDistance;

      // Ensure the nudge doesn't push beyond minX or maxX
      let newCenterX = currentCenterX + nudgeX;
      newCenterX = clamp(newCenterX, minX, maxX);

      // Update module position
      module.posX += (newCenterX - currentCenterX) / aspectRatio;
      updateModulePosition(module, false);
    });

    updateGridContainerSize();
    saveSettings();
  }
      
}

function createModuleButtons() {
  moduleTypes.forEach(module => {
    const button = document.createElement('button');
    button.id = `add${module.type.charAt(0).toUpperCase() + module.type.slice(1)}`;
    button.textContent = module.label;
    button.style.setProperty('--module-hue', module.baseHue);
    button.style.setProperty('--module-sat', module.saturation!=undefined ? module.saturation : 50);
    
    addModuleContainer.appendChild(button);
    button.addEventListener('mousedown', (e) => {
      if( movingModule ){  return;  }      
      addModule(module.type, {}, e);
    });
  });
}

function setupModuleHeaderDragDrop() {
  window.movingModule = null;
  
  document.addEventListener('mousemove', (e) => {
    if( ! movingModule )  return; 
    if (e.clientX === 0 && e.clientY === 0)  return;
    
    const gridRect = gridContainer.getBoundingClientRect();
    movingModule.posX = e.clientX - gridRect.left - movingModule.dragstartX;
    movingModule.posY = e.clientY - gridRect.top - movingModule.dragstartY;
    updateModulePosition( movingModule, !movingModule.firstPlace );
  });

  document.addEventListener('mouseup', () => {
    if( !movingModule )  return;
    
    //if first place from the button, we let them mouseup
    //  and leave drag on for a click place
    if ( movingModule.firstPlace ){    
      const moduleRect = movingModule.div.getBoundingClientRect();    
      if( moduleRect.bottom > window.innerHeight ) {
        return;
      }else{
        movingModule.firstPlace=false;
      }
    }
      
    updateModulePosition(movingModule);
    saveSettings();
    
    movingModule.div.classList.remove('dragging');
    movingModule=null;
  });
}  setupModuleHeaderDragDrop();

startButton.addEventListener('mousedown', async (e) => {
  if (!audioCtx) {
    e.stopPropagation();
    await initializeAudioContext();
    startButton.textContent = 'WebAudio On';    
    startButton.classList.toggle('stop', false);
    startButton.style.boxShadow = `0px 0px 6px #77bb77cc`;
    for(let i=0;i<4;i++){  setRandomTitleColors();  } 
    titlecolorer = createAudioTimedLoop( audioCtx, setRandomTitleColors, 1 );
    titlecolorer.start();
    
    document.removeEventListener('mousedown', startAudio);
    document.removeEventListener('keydown', startAudio);
  } else if (audioCtx.state === 'running') {
    await audioCtx.suspend();   
    startButton.classList.toggle('stop', true);
    startButton.textContent = 'WebAudio Off';
    
    resetTitleColors();
    startButton.style.boxShadow = ``;
    titlecolorer.stop();
  } else {
    await audioCtx.resume();
    modules.forEach(module => {
      module.destroyAudio();
      module.initializeAudio(audioCtx);
    });
    modules.forEach(module => updateModule(module));
    startButton.textContent = 'WebAudio On';
    startButton.classList.toggle('stop', false);
    startButton.style.boxShadow = `0px 0px 6px #77bb77cc`;
    for(let i=0;i<4;i++){  setRandomTitleColors();  } 
    titlecolorer = createAudioTimedLoop( audioCtx, setRandomTitleColors, 1 );
    titlecolorer.start();
  }
});

isInterfaceHidden = false;
const headerContainer = document.querySelector('.header-container');
const controlsContainer = document.querySelector('.controls-container');
document.addEventListener('keydown', (e) => {
  //space only for start/stops
  if (e.code === 'Space') {      
    if (!audioCtx || audioCtx.state!='running') {
      startButton.click();
    }
    e.preventDefault();
    e.stopPropagation();
  }else
  if (e.key === 'Tab') {
    e.preventDefault();
    e.stopPropagation();
    isInterfaceHidden = !isInterfaceHidden;
   
    headerContainer.classList.toggle('hidden', isInterfaceHidden);
    controlsContainer.classList.toggle('hidden', isInterfaceHidden);
    addModuleContainer.classList.toggle('hidden', isInterfaceHidden);
  }
  
  
});

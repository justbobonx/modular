/*
  js/connections.js

  SVG connection lines (cables): drawing, highlighting, drag-and-drop wiring and line cuts.
*/

function setupConnectionDragDrop() {
  window.tempLine = null;
  window.draggingConnection = null;
  window.currentDropCircle = null;
  document.addEventListener('mousemove', (e) => {
    if ( draggingConnection!=null) {
      const gridRect = gridContainer.getBoundingClientRect();
      updateSvgLine( tempLine, e.clientX - gridRect.left, e.clientY - gridRect.top);
      
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.drop-circle');
      if (target !== currentDropCircle) {
        if (currentDropCircle) {
          currentDropCircle.classList.remove('drag-over');
        }
        if (target) {
          target.classList.add('drag-over');
        }
        currentDropCircle = target;
      }
    }
  });

  document.addEventListener('mouseup', (e) => {
    if ( draggingConnection!=null ) {        
      draggingConnection.classList.remove('dragging');
      if (tempLine) {
        tempLine.remove();
        tempLine = null;
      }
      
      if (currentDropCircle) {
        currentDropCircle.classList.remove('drag-over');
      }
      
      const sourceId = draggingConnection.dataset.source;
      // Temporarily hide tempLine to detect element under cursor
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.drop-circle');
      if (target) {
        const targetId = target.dataset.target;
        let destinations = connections.get(sourceId) || [];
        if (!destinations.includes(targetId)) {  //don't duplicate
          destinations.push(targetId);
        }
        if (destinations.length === 0) {
          connections.delete(sourceId);
        } else {
          connections.set(sourceId, destinations);
        }
        updateModule(sourceId);
        updateModule(targetId);
        saveSettings();
      }
      
      draggingConnection = null;
      redrawConnectionLines();
    }
  });
} setupConnectionDragDrop();

function setupLineCutsAndInfo() {
  window.isCtrlPressed = false;

  function setCtrlState(on) {
    isCtrlPressed = on;
    const lines = connectionLines.querySelectorAll('.connection-line');
    lines.forEach(line => {
      if (on) {
        line.classList.add('cuttable');
      } else {
        line.classList.remove('cuttable');
      }
    });
  }

  document.addEventListener('keydown', (event) => {
    setCtrlState(event.ctrlKey);
  });

  document.addEventListener('keyup', (event) => {
    setCtrlState(event.ctrlKey);
  });

  window.addEventListener('blur', () => {
    setCtrlState(false);
  });

  showDebugInfo = function(event, sourceId, destination) {
    let debugInfo = document.getElementById('debugInfo');
    if (!debugInfo) {
      debugInfo = document.createElement('div');
      debugInfo.id = 'debugInfo';
      debugInfo.className = 'debug-info';
      document.body.appendChild(debugInfo);
    }

    const sourceModule = modules.find(mod => sourceId.startsWith(`${mod.id}:`));
    const destModule = modules.find(mod => destination.startsWith(`${mod.id}:`));
    const sourceParam = sourceId.split(':')[1];
    const [destId, destParam, mode] = destination.split(':');
    const sourceLabel = sourceModule ? `${sourceModule.id} ${sourceModule.modType} : ${sourceParam}` : sourceId;
    const destLabel = destModule ? `${destId} ${destModule.modType} : ${destParam} (${mode})` : destination;

    const isMuted = mutes.includes(`${sourceId}:out`) || mutes.includes(destination);
    const connectString = isMuted ? "↓ muted ↓" : "↓ ↓ ↓";
    debugInfo.innerHTML = `${sourceLabel}<br>${connectString}<br>${destLabel}`;
    debugInfo.style.display = 'block';
    debugInfo.style.borderColor = sourceModule ? `hsl(${sourceModule.hue}, 50%, 60%)` : '#555555';
    debugInfo.style.color = sourceModule ? `hsl(${destModule.hue}, 40%, 70%)` : '#555555';
    updateDebugInfoPosition(event);
  }

  updateDebugInfoPosition = function(event) {
    const debugInfo = document.getElementById('debugInfo');
    if (debugInfo) {
      const scrollX = window.scrollX || document.documentElement.scrollLeft;
      const scrollY = window.scrollY || document.documentElement.scrollTop;
      debugInfo.style.left = `${event.clientX + scrollX + 10}px`;
      debugInfo.style.top = `${event.clientY + scrollY + 10}px`;
    }
  }

  hideDebugInfo = function() {
    const debugInfo = document.getElementById('debugInfo');
    if (debugInfo) {
      debugInfo.style.display = 'none';
    }
  }
  
}  setupLineCutsAndInfo();

function createConnectionLine(module, sourceId, destination, sourceRect, targetRect, gridRect) {
  const line = createSvgLine(sourceRect, targetRect, gridRect, module.hue);
  if (isCtrlPressed) {
    line.classList.add('cuttable');
  }  
  line.dataset.sourceId = sourceId;
  line.dataset.destination = destination;
  
  line.addEventListener('mouseenter', (e) => {
    if (isCtrlPressed) {
      showDebugInfo(e, sourceId, destination);
    }
  });
  line.addEventListener('mousemove', (e) => {
    if (isCtrlPressed) {
      updateDebugInfoPosition(e);
    }
  });
  line.addEventListener('mouseleave', () => {
    hideDebugInfo();
  });
  
  return line;
}

const lidDroop = 5/50;

function createSvgLine(sourceRect, targetRect, gridRect, hue) {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.style.stroke = `hsla(${hue}, 50%, 50%, .8)`;
  path.style.strokeLinecap = 'round';

  const sourceCenterX = sourceRect.left + sourceRect.width / 2;
  const sourceCenterY = sourceRect.top + sourceRect.height / 2;
  const targetCenterX = targetRect.left + targetRect.width / 2;
  const targetCenterY = targetRect.top + targetRect.height / 2;

  const dx = targetCenterX - sourceCenterX;
  const dy = targetCenterY - sourceCenterY;
  const length = Math.sqrt(dx * dx + dy * dy);
  const unitDx = length > 0 ? dx / length : 0;
  const unitDy = length > 0 ? dy / length : 0;

  const sOffset = 6;
  const dOffset = 5;
  const sourceOffsetX = unitDx * sOffset;
  const sourceOffsetY = unitDy * sOffset;
  const targetOffsetX = unitDx * dOffset;
  const targetOffsetY = unitDy * dOffset;

  const startX = Math.floor(sourceCenterX - gridRect.left + sourceOffsetX) - 1;
  const startY = Math.floor(sourceCenterY - gridRect.top + sourceOffsetY) - 1;
  const endX = Math.floor(targetCenterX - gridRect.left - targetOffsetX) - 1;
  const endY = Math.floor(targetCenterY - gridRect.top - targetOffsetY) - 1;

  const midX = (startX + endX) / 2;
  const midY = (startY + endY) / 2 + length*lidDroop;

  const pathData = `M ${startX} ${startY} Q ${midX} ${midY} ${endX} ${endY}`;
  path.setAttribute('d', pathData);

  path.classList.add('connection-line');
  path.style.visibility = 'visible';
  return path;
}

function updateSvgLine( line, endX, endY ) {
  const pathData = line.getAttribute('d');
  const startX = parseFloat(pathData.match(/M\s+([\d.-]+)/)[1]);
  const startY = parseFloat(pathData.match(/M\s+[\d.-]+\s+([\d.-]+)/)[1]);
  
  const length = Math.sqrt( (endX - startX)**2 + (endY - startY)**2 );

  const midX = (startX + endX) / 2;
  const midY = (startY + endY) / 2 + length*lidDroop;
  
  line.setAttribute('d', `M ${startX} ${startY} Q ${midX} ${midY} ${endX} ${endY}`);
}

function highlightConnectionLines(sourceId, targetId) {
  const lines = connectionLines.querySelectorAll('.connection-line');
  lines.forEach(line => {
    if ((sourceId && line.dataset.sourceId === sourceId) || 
        (targetId && line.dataset.destination === targetId)) {
       line.classList.add('highlighted');
    }
  });
}

function unhighlightConnectionLines() {
  const lines = connectionLines.querySelectorAll('.connection-line');
  lines.forEach(line => {
    const [moduleId] = line.dataset.sourceId.split(':');
    const module = modules.find(mod => mod.id === parseInt(moduleId));
    if (module) {
      line.classList.remove('highlighted');
    }
  });
}

function redrawConnectionLines() {
  connectionLines.innerHTML = '';
  for (const [sourceId, destinations] of connections.entries()) {
    const [moduleId] = sourceId.split(':');
    const module = modules.find(mod => mod.id === parseInt(moduleId));
    if (!module) continue;

    destinations.forEach(destination => {
      if (!modules.find(mod => destination.startsWith(`${mod.id}:`))) {
        return;
      }
      const sourceCircle = module.div.querySelector(`.drag-circle[data-source="${sourceId}"]`);
      if (!sourceCircle) return;

      const [targetId] = destination.split(':');
      const targetModule = modules.find(mod => mod.id === parseInt(targetId));
      if (targetModule) {
        const targetCircle = targetModule.div.querySelector(`.drop-circle[data-target="${destination}"]`);
        if (targetCircle) {
          const sourceRect = sourceCircle.getBoundingClientRect();
          const targetRect = targetCircle.getBoundingClientRect();
          const gridRect = gridContainer.getBoundingClientRect();
          const line = createConnectionLine(module, sourceId, destination, sourceRect, targetRect, gridRect);
          if (mutes.includes(`${sourceId}:out`) || mutes.includes(destination)) {
            line.classList.add('muted');
          }
          line.style.visibility = 'visible';
          line.addEventListener('click', () => deleteConnection(sourceId, destination));
          connectionLines.appendChild(line);
        }
      }
    });
  }
}

function deleteConnection(sourceId, destination) {
  const destinations = connections.get(sourceId) || [];
  connections.set(sourceId, destinations.filter(dest => dest !== destination));
  if (connections.get(sourceId).length === 0){
    connections.delete(sourceId);
  }
  updateModule(sourceId);
  updateModule(destination);
  redrawConnectionLines();
  hideDebugInfo(); 
  saveSettings();
}

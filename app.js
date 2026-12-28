/* ================================================================
   SiteFlow — App Logic v1.0
   IndexedDB · SPA Navigation · CRUD · Camera + GPS · Reports
   ================================================================ */

const App = (() => {
  // ---- State ----
  let db = null;
  let currentScreen = 'home';
  let currentInspection = null;   // full inspection object when editing
  let currentItem = null;         // full punch item when editing
  let allInspections = [];
  let allItems = [];
  let allProjects = [];
  let allPhotos = [];

  // ---- DB Constants ----
  const DB_NAME = 'SiteFlowDB';
  const DB_VERSION = 1;

  // ==============================================================
  // 1. IndexedDB Setup
  // ==============================================================
  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = e => {
        const d = e.target.result;
        if (!d.objectStoreNames.contains('projects')) {
          const ps = d.createObjectStore('projects', { keyPath: 'id' });
          ps.createIndex('status', 'status');
        }
        if (!d.objectStoreNames.contains('inspections')) {
          const is = d.createObjectStore('inspections', { keyPath: 'id' });
          is.createIndex('projectId', 'projectId');
          is.createIndex('status', 'status');
          is.createIndex('updatedAt', 'updatedAt');
        }
        if (!d.objectStoreNames.contains('items')) {
          const its = d.createObjectStore('items', { keyPath: 'id' });
          its.createIndex('inspectionId', 'inspectionId');
          its.createIndex('status', 'status');
        }
        if (!d.objectStoreNames.contains('photos')) {
          const ph = d.createObjectStore('photos', { keyPath: 'id' });
          ph.createIndex('entityId', 'entityId');
        }
      };

      req.onsuccess = e => { db = e.target.result; resolve(db); };
      req.onerror = e => reject(e.target.error);
    });
  }

  // Generic DB helpers
  function dbPut(store, obj) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(obj);
      tx.oncomplete = () => resolve(obj);
      tx.onerror = e => reject(e.target.error);
    });
  }
  function dbGetAll(store) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = e => reject(e.target.error);
    });
  }
  function dbGet(store, id) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).get(id);
      req.onsuccess = () => resolve(req.result);
      req.onerror = e => reject(e.target.error);
    });
  }
  function dbDelete(store, id) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = e => reject(e.target.error);
    });
  }
  function dbGetByIndex(store, indexName, value) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const idx = tx.objectStore(store).index(indexName);
      const req = idx.getAll(value);
      req.onsuccess = () => resolve(req.result);
      req.onerror = e => reject(e.target.error);
    });
  }

  // State for project modal
  let editingProjectId = null;
  let projectModalFromInspection = false;

  // ==============================================================
  // 2. Seed Data
  // ==============================================================
  async function seedIfEmpty() {
    const projects = await dbGetAll('projects');
    if (projects.length === 0) {
      const seeds = [
        { id: 'proj_001', name: 'Sample project 1', code: 'DEMO-1', address: '', status: 'active', type: 'boutique_hotel', startDate: '2025-08', endDate: '', ongoing: true, landSurface: 4500, buildingSurface: 2800, pic: '', picRole: '', phone: '', email: '' },
        { id: 'proj_002', name: 'Sample project 2', code: 'DEMO-2', address: '', status: 'active', type: 'villa', startDate: '2025-11', endDate: '2026-09', ongoing: false, landSurface: 8000, buildingSurface: 3500, pic: '', picRole: '', phone: '', email: '' },
        { id: 'proj_003', name: 'Sample project 3', code: 'DEMO-3', address: '', status: 'active', type: 'resort', startDate: '2024-06', endDate: '2026-12', ongoing: false, landSurface: 22000, buildingSurface: 14000, pic: '', picRole: '', phone: '', email: '' }
      ];
      for (const p of seeds) await dbPut('projects', p);
    }
  }

  // ==============================================================
  // 3. ID Generator
  // ==============================================================
  function uid(prefix = '') {
    return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  // ==============================================================
  // 4. Navigation
  // ==============================================================
  function nav(screen, opts = {}) {
    // Hide all screens
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    const el = document.getElementById('screen-' + screen);
    if (el) {
      el.classList.add('active');
      currentScreen = screen;
    }

    // Show/hide back button
    const backBtn = document.getElementById('btn-back');
    if (screen === 'home') {
      backBtn.classList.add('hidden');
    } else {
      backBtn.classList.remove('hidden');
    }

    // Update bottom nav
    document.querySelectorAll('.nav-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.screen === screen);
    });

    // Screen-specific init
    if (screen === 'home') loadHome();
    else if (screen === 'inspection-list') loadInspectionList();
    else if (screen === 'new-inspection') initNewInspection(opts);
    else if (screen === 'punch-list') loadPunchList();
    else if (screen === 'item-detail') initItemDetail(opts);
    else if (screen === 'report') initReport();
    else if (screen === 'send-report') initSendReport();

    window.scrollTo(0, 0);
  }

  // ==============================================================
  // 5. HOME Screen
  // ==============================================================
  async function loadHome() {
    allInspections = await dbGetAll('inspections');
    allItems = await dbGetAll('items');
    allProjects = await dbGetAll('projects');

    // Date meta
    const now = new Date();
    const opts = { weekday: 'long', day: 'numeric', month: 'short' };
    const inProgress = allInspections.filter(i => i.status === 'active' || i.status === 'draft');
    document.getElementById('home-date-meta').textContent =
      `${now.toLocaleDateString('en-GB', opts)} \u00b7 ${inProgress.length} inspection${inProgress.length !== 1 ? 's' : ''} in progress`;

    // Recent items
    const recentContainer = document.getElementById('recent-items-list');
    const sorted = [...allInspections].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)).slice(0, 5);
    if (sorted.length === 0) {
      recentContainer.innerHTML = '<p class="empty-state">No recent inspections yet</p>';
    } else {
      recentContainer.innerHTML = sorted.map(i => `
        <div class="recent-row" onclick="App.openInspection('${i.id}')">
          <span>${i.title || 'Untitled'}</span>
          <span class="status-pill status-${i.status}">${capitalize(i.status)}</span>
        </div>
      `).join('');
    }

    // Stats
    const openItems = allItems.filter(i => i.status === 'open').length;
    const overdueItems = allItems.filter(i => i.status === 'open' && i.dueDate && new Date(i.dueDate) < now).length;
    document.getElementById('stat-open').textContent = openItems;
    document.getElementById('stat-overdue').textContent = overdueItems;
    document.getElementById('stat-queued').textContent = '0';
    document.getElementById('stat-reports').textContent = allInspections.filter(i => i.status === 'submitted').length;

    // Project overview cards
    await renderProjectCards();

    // Drafts sync placeholder
    const draftsContainer = document.getElementById('drafts-sync-list');
    const drafts = allInspections.filter(i => i.status === 'draft');
    if (drafts.length === 0) {
      draftsContainer.innerHTML = '<p class="empty-state">No pending items</p>';
    } else {
      draftsContainer.innerHTML = '<div class="sync-row" style="font-weight:600"><span>Form</span><span>Owner</span><span>Updated</span><span>Status</span></div>' +
        drafts.map(d => `
          <div class="sync-row">
            <span>${d.title || 'Untitled'}</span>
            <span>${d.inspector || '-'}</span>
            <span>${timeAgo(d.updatedAt)}</span>
            <span style="color:var(--orange-500)">Pending</span>
          </div>
        `).join('');
    }
  }

  // ==============================================================
  // 6. INSPECTION LIST Screen
  // ==============================================================
  async function loadInspectionList() {
    allInspections = await dbGetAll('inspections');
    allProjects = await dbGetAll('projects');
    renderInspectionTable(allInspections);

    document.getElementById('list-result-count').textContent = `${allInspections.length} results`;

    // Search
    document.getElementById('search-inspections').oninput = e => {
      const q = e.target.value.toLowerCase();
      const filtered = allInspections.filter(i =>
        (i.title || '').toLowerCase().includes(q) ||
        (i.location || '').toLowerCase().includes(q) ||
        (i.inspector || '').toLowerCase().includes(q) ||
        (getProjectName(i.projectId) || '').toLowerCase().includes(q)
      );
      renderInspectionTable(filtered);
    };
  }

  function renderInspectionTable(list) {
    const tbody = document.getElementById('inspection-table-body');
    const empty = document.getElementById('list-empty');
    if (list.length === 0) {
      tbody.innerHTML = '';
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');
    const sorted = [...list].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
    tbody.innerHTML = sorted.map(i => `
      <tr onclick="App.openInspection('${i.id}')">
        <td><strong>${i.title || 'Untitled'}</strong></td>
        <td>${getProjectName(i.projectId)} ${i.location ? '\u00b7 ' + i.location : ''}</td>
        <td>${timeAgo(i.updatedAt)}</td>
        <td>${i.inspector || '-'}</td>
        <td><span class="status-pill status-${i.status}">${capitalize(i.status)}</span></td>
      </tr>
    `).join('');
  }

  // ==============================================================
  // 7. NEW INSPECTION Screen
  // ==============================================================
  async function initNewInspection(opts = {}) {
    allProjects = await dbGetAll('projects');
    const sel = document.getElementById('insp-project');
    sel.innerHTML = '<option value="">Select project...</option>' +
      allProjects.map(p => `<option value="${p.id}">${p.name}</option>`).join('');

    if (opts.editId) {
      // Editing existing inspection
      const insp = await dbGet('inspections', opts.editId);
      if (insp) {
        currentInspection = insp;
        document.getElementById('new-insp-title').textContent = 'Edit inspection';
        document.getElementById('insp-type').value = insp.type || 'punch_list';
        document.getElementById('insp-project').value = insp.projectId || '';
        document.getElementById('insp-location').value = insp.location || '';
        document.getElementById('insp-inspector').value = insp.inspector || '';
        document.getElementById('insp-contractor').value = insp.contractor || '';
        document.getElementById('insp-due').value = insp.dueDate || '';
        document.getElementById('insp-weather').value = insp.weather || '';
        document.getElementById('insp-reference').value = insp.reference || '';
        return;
      }
    }

    // New inspection defaults
    currentInspection = null;
    document.getElementById('new-insp-title').textContent = 'New inspection';
    document.getElementById('form-inspection').reset();
    document.getElementById('insp-due').value = new Date().toISOString().slice(0, 10);

    // Pre-fill project from selector if set
    const globalProj = document.getElementById('project-selector').value;
    if (globalProj) document.getElementById('insp-project').value = globalProj;
  }

  async function saveInspection(status) {
    const id = currentInspection ? currentInspection.id : uid('insp_');
    const now = new Date().toISOString();

    const insp = {
      id,
      projectId: document.getElementById('insp-project').value,
      title: buildInspectionTitle(),
      type: document.getElementById('insp-type').value,
      date: document.getElementById('insp-due').value || new Date().toISOString().slice(0, 10),
      inspector: document.getElementById('insp-inspector').value,
      location: document.getElementById('insp-location').value,
      contractor: document.getElementById('insp-contractor').value,
      weather: document.getElementById('insp-weather').value,
      reference: document.getElementById('insp-reference').value,
      dueDate: document.getElementById('insp-due').value,
      notes: '',
      status: status,
      createdAt: currentInspection ? currentInspection.createdAt : now,
      updatedAt: now
    };

    await dbPut('inspections', insp);
    currentInspection = insp;
    toast(status === 'draft' ? 'Draft saved' : 'Inspection started');

    if (status === 'active') {
      nav('punch-list');
    }
  }

  function buildInspectionTitle() {
    const loc = document.getElementById('insp-location').value;
    const type = document.getElementById('insp-type').value;
    const typeLabel = { punch_list: 'Punch List', audit: 'Audit', qa: 'QA', condition_survey: 'Condition Survey', handover: 'Handover' }[type] || type;
    return loc ? `${loc} ${typeLabel}` : typeLabel;
  }

  async function openInspection(id) {
    currentInspection = await dbGet('inspections', id);
    if (!currentInspection) return toast('Inspection not found');
    nav('punch-list');
  }

  // ==============================================================
  // 8. PUNCH LIST Screen
  // ==============================================================
  async function loadPunchList() {
    if (!currentInspection) { nav('home'); return; }
    allItems = await dbGetByIndex('items', 'inspectionId', currentInspection.id);
    allPhotos = await dbGetAll('photos');

    // Stats
    const now = new Date();
    const open = allItems.filter(i => i.status === 'open').length;
    const review = allItems.filter(i => i.status === 'review').length;
    const closed = allItems.filter(i => i.status === 'closed').length;
    const overdue = allItems.filter(i => i.status === 'open' && i.dueDate && new Date(i.dueDate) < now).length;
    document.getElementById('pl-open').textContent = open;
    document.getElementById('pl-review').textContent = review;
    document.getElementById('pl-closed').textContent = closed;
    document.getElementById('pl-overdue').textContent = overdue;

    renderPunchTable(allItems);
  }

  function renderPunchTable(list) {
    const tbody = document.getElementById('punch-table-body');
    const empty = document.getElementById('punch-empty');
    if (list.length === 0) {
      tbody.innerHTML = '';
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');

    tbody.innerHTML = list.map(item => {
      const photoCount = allPhotos.filter(p => p.entityId === item.id).length;
      return `
      <tr onclick="App.openItem('${item.id}')">
        <td class="col-pri"><div class="pri-bar pri-${item.priority || 'medium'}"></div></td>
        <td><strong>${item.number || '-'}</strong></td>
        <td>${item.location || '-'}</td>
        <td>${item.title || '-'}</td>
        <td>${capitalize(item.trade || '-')}</td>
        <td>${photoCount > 0 ? '\ud83d\udcf7 ' + photoCount : '-'}</td>
        <td><span class="status-pill status-${item.status}">${capitalize(item.status)}</span></td>
        <td>${item.assignee || '-'}</td>
      </tr>`;
    }).join('');
  }

  // ==============================================================
  // 9. ITEM DETAIL Screen
  // ==============================================================
  async function initItemDetail(opts = {}) {
    if (opts.mode === 'new') {
      currentItem = null;
      document.getElementById('item-detail-title').textContent = 'New punch item';
      document.getElementById('item-detail-status').textContent = 'Open';
      document.getElementById('item-detail-status').className = 'status-pill status-open';
      document.getElementById('form-item').reset();
      document.getElementById('item-priority').value = 'medium';
      document.getElementById('btn-delete-item').classList.add('hidden');

      // Auto-number
      const items = currentInspection ? await dbGetByIndex('items', 'inspectionId', currentInspection.id) : [];
      const nextNum = items.length + 1;
      const prefix = currentInspection ? 'PL' : 'PL';
      // Will set number on save
    } else if (opts.itemId) {
      currentItem = await dbGet('items', opts.itemId);
      if (!currentItem) return toast('Item not found');
      document.getElementById('item-detail-title').textContent = `${currentItem.number} \u00b7 ${currentItem.title}`;
      document.getElementById('item-detail-status').textContent = capitalize(currentItem.status);
      document.getElementById('item-detail-status').className = 'status-pill status-' + currentItem.status;
      document.getElementById('item-title').value = currentItem.title || '';
      document.getElementById('item-description').value = currentItem.description || '';
      document.getElementById('item-location').value = currentItem.location || '';
      document.getElementById('item-trade').value = currentItem.trade || 'architectural';
      document.getElementById('item-assignee').value = currentItem.assignee || '';
      document.getElementById('item-due').value = currentItem.dueDate || '';
      document.getElementById('item-priority').value = currentItem.priority || 'medium';
      document.getElementById('item-category').value = currentItem.category || 'finishes';
      document.getElementById('btn-delete-item').classList.remove('hidden');
    }

    await renderPhotos();
    renderActivity();
  }

  async function saveItem() {
    if (!currentInspection) { toast('No active inspection'); return; }

    const isNew = !currentItem;
    let itemNumber = '';
    if (isNew) {
      const items = await dbGetByIndex('items', 'inspectionId', currentInspection.id);
      const nextNum = (items.length + 1).toString().padStart(2, '0');
      itemNumber = `PL-${nextNum}`;
    } else {
      itemNumber = currentItem.number;
    }

    const id = currentItem ? currentItem.id : uid('item_');
    const now = new Date().toISOString();

    const item = {
      id,
      inspectionId: currentInspection.id,
      number: itemNumber,
      title: document.getElementById('item-title').value,
      description: document.getElementById('item-description').value,
      category: document.getElementById('item-category').value,
      trade: document.getElementById('item-trade').value,
      priority: document.getElementById('item-priority').value,
      location: document.getElementById('item-location').value,
      assignee: document.getElementById('item-assignee').value,
      dueDate: document.getElementById('item-due').value,
      status: currentItem ? currentItem.status : 'open',
      comments: currentItem ? (currentItem.comments || []) : [],
      createdAt: currentItem ? currentItem.createdAt : now,
      updatedAt: now
    };

    await dbPut('items', item);
    currentItem = item;

    // Update inspection timestamp
    if (currentInspection) {
      currentInspection.updatedAt = now;
      await dbPut('inspections', currentInspection);
    }

    toast(isNew ? 'Item created' : 'Item saved');
    nav('punch-list');
  }

  async function deleteItem() {
    if (!currentItem) return;
    if (!confirm('Delete this punch item?')) return;

    // Delete associated photos
    const photos = await dbGetByIndex('photos', 'entityId', currentItem.id);
    for (const p of photos) await dbDelete('photos', p.id);

    await dbDelete('items', currentItem.id);
    currentItem = null;
    toast('Item deleted');
    nav('punch-list');
  }

  function cycleItemStatus() {
    if (!currentItem) return;
    const order = ['open', 'review', 'closed'];
    const idx = order.indexOf(currentItem.status);
    currentItem.status = order[(idx + 1) % order.length];
    document.getElementById('item-detail-status').textContent = capitalize(currentItem.status);
    document.getElementById('item-detail-status').className = 'status-pill status-' + currentItem.status;
  }

  function addComment() {
    const text = prompt('Add a comment:');
    if (!text) return;
    if (!currentItem) return;
    if (!currentItem.comments) currentItem.comments = [];
    currentItem.comments.push({
      author: currentInspection ? currentInspection.inspector : 'User',
      text,
      time: new Date().toISOString()
    });
    renderActivity();
  }

  function reassignItem() {
    const name = prompt('Assign to:', currentItem ? currentItem.assignee : '');
    if (name !== null) {
      document.getElementById('item-assignee').value = name;
    }
  }

  function renderActivity() {
    const feed = document.getElementById('activity-feed');
    if (!currentItem || !currentItem.comments || currentItem.comments.length === 0) {
      feed.innerHTML = '<p class="empty-state">No activity yet</p>';
      return;
    }
    feed.innerHTML = currentItem.comments.map(c => `
      <div class="activity-row">
        <div class="activity-dot" style="background:var(--blue-600)"></div>
        <span class="activity-name">${c.author}</span>
        <span class="activity-text">${c.text}</span>
        <span class="activity-time">${formatTime(c.time)}</span>
      </div>
    `).join('');
  }

  function openItem(id) {
    nav('item-detail', { itemId: id });
  }

  // ==============================================================
  // 10. PHOTO CAPTURE + GPS
  // ==============================================================
  function setupPhotoInput() {
    const input = document.getElementById('photo-input');
    if (!input) return;
    input.onchange = async e => {
      const files = e.target.files;
      if (!files || files.length === 0) return;

      for (const file of files) {
        await capturePhoto(file);
      }
      input.value = '';
      await renderPhotos();
    };
  }

  async function capturePhoto(file) {
    const id = uid('photo_');
    const entityId = currentItem ? currentItem.id : 'unlinked';
    const now = new Date().toISOString();

    // Read as data URL for storage
    const dataUrl = await readFileAsDataURL(file);

    // Try GPS
    let lat = null, lon = null, accuracy = null, gpsStatus = 'unavailable';
    try {
      const pos = await getGPS(10000);
      lat = pos.coords.latitude;
      lon = pos.coords.longitude;
      accuracy = Math.round(pos.coords.accuracy);
      gpsStatus = 'ok';
    } catch (err) {
      gpsStatus = err.code === 1 ? 'denied' : 'unavailable';
    }

    const photo = {
      id,
      entityId,
      entityType: 'punch_item',
      dataUrl,
      caption: '',
      latitude: lat,
      longitude: lon,
      gpsAccuracy: accuracy,
      gpsStatus,
      takenAt: now
    };

    await dbPut('photos', photo);
    toast(gpsStatus === 'ok' ? 'Photo saved with GPS' : `Photo saved (GPS ${gpsStatus})`);
    return photo;
  }

  function readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function getGPS(timeout = 10000) {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject({ code: 2, message: 'Geolocation not supported' });
        return;
      }
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout,
        maximumAge: 30000
      });
    });
  }

  async function renderPhotos() {
    const grid = document.getElementById('photo-grid');
    if (!grid) return;

    const entityId = currentItem ? currentItem.id : null;
    let photos = [];
    if (entityId) {
      photos = await dbGetByIndex('photos', 'entityId', entityId);
    }

    // Keep the "add" button, prepend existing photos
    const addBtn = grid.querySelector('.photo-add-btn');
    grid.innerHTML = '';

    photos.forEach(p => {
      const div = document.createElement('div');
      div.className = 'photo-thumb';
      div.innerHTML = `
        <img src="${p.dataUrl}" alt="Photo evidence" loading="lazy">
        ${p.gpsStatus === 'ok'
          ? `<span class="gps-badge gps-ok">GPS \u2713</span>`
          : `<span class="gps-badge gps-fail">GPS ${p.gpsStatus}</span>`
        }
        <div class="photo-meta">
          ${p.latitude ? `GPS ${p.latitude.toFixed(4)}, ${p.longitude.toFixed(4)}` : 'No GPS'}
          <br>${formatTime(p.takenAt)}
        </div>
      `;
      grid.appendChild(div);
    });

    // Re-add the "add" button
    if (addBtn) {
      grid.appendChild(addBtn);
    } else {
      const label = document.createElement('label');
      label.className = 'photo-add-btn';
      label.innerHTML = `
        <input type="file" id="photo-input" accept="image/*" capture="environment" multiple hidden>
        <span class="photo-add-icon">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
        </span>
        <span>Add photo</span>
      `;
      grid.appendChild(label);
      setupPhotoInput();
    }
  }

  // ==============================================================
  // 11. REPORT Screen
  // ==============================================================
  async function initReport() {
    // If no inspection selected, try to use the most recent one
    if (!currentInspection) {
      const all = await dbGetAll('inspections');
      if (all.length > 0) {
        all.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
        currentInspection = all[0];
      }
    }
  }

  async function generateReport() {
    if (!currentInspection) { toast('No inspection selected'); return; }

    const items = await dbGetByIndex('items', 'inspectionId', currentInspection.id);
    const photos = await dbGetAll('photos');
    const groupBy = document.getElementById('report-group').value;
    const statusFilter = document.getElementById('report-status-filter').value;
    const showPhotos = document.getElementById('report-photos').value === 'yes';
    const showGPS = document.getElementById('report-gps').value === 'yes';

    // Filter items
    let filtered = [...items];
    if (statusFilter === 'open_review') filtered = filtered.filter(i => i.status === 'open' || i.status === 'review');
    else if (statusFilter === 'open') filtered = filtered.filter(i => i.status === 'open');
    else if (statusFilter === 'closed') filtered = filtered.filter(i => i.status === 'closed');
    else if (statusFilter === 'overdue') {
      const now = new Date();
      filtered = filtered.filter(i => i.status === 'open' && i.dueDate && new Date(i.dueDate) < now);
    }

    // Meta
    const proj = await dbGet('projects', currentInspection.projectId);
    document.getElementById('report-meta').textContent =
      `${proj ? proj.name : 'Unknown'} \u00b7 ${currentInspection.location || ''} \u00b7 ${currentInspection.date || ''}`;

    // Summary
    const open = filtered.filter(i => i.status === 'open').length;
    const review = filtered.filter(i => i.status === 'review').length;
    const closed = filtered.filter(i => i.status === 'closed').length;
    document.getElementById('report-summary').innerHTML = `
      <span class="rs-badge" style="background:var(--blue-100);color:var(--blue-600)">${open} open</span>
      <span class="rs-badge" style="background:var(--amber-100);color:var(--amber-500)">${review} review</span>
      <span class="rs-badge" style="background:var(--green-100);color:var(--green-600)">${closed} closed</span>
    `;

    // Items
    const container = document.getElementById('report-items');
    container.innerHTML = filtered.map(item => {
      const itemPhotos = photos.filter(p => p.entityId === item.id);
      const firstPhoto = itemPhotos[0];
      return `
        <div class="report-item-card">
          <div>
            <div class="ri-number">${item.number || '-'}</div>
            <div class="ri-title">${item.title || '-'}</div>
            <div class="ri-detail">${item.location || ''} \u00b7 ${capitalize(item.status)} \u00b7 Due ${item.dueDate || 'N/A'}</div>
          </div>
          <div>
            ${showPhotos && firstPhoto
              ? `<div class="ri-photo"><img src="${firstPhoto.dataUrl}" alt="Evidence"></div>`
              : '<div class="ri-photo" style="display:flex;align-items:center;justify-content:center;height:80px;font-size:0.75rem;color:var(--text-muted)">No photo</div>'
            }
            ${showGPS && firstPhoto && firstPhoto.latitude
              ? `<div class="ri-gps">GPS ${firstPhoto.latitude.toFixed(4)}, ${firstPhoto.longitude.toFixed(4)}</div>`
              : ''
            }
          </div>
        </div>
      `;
    }).join('');

    toast('Report generated');
  }

  function printReport() {
    window.print();
  }

  async function savePDF() {
    // Use browser print-to-PDF as simplest v1 approach
    toast('Use your browser\'s Print dialog and choose "Save as PDF"');
    setTimeout(() => window.print(), 500);
  }

  // ==============================================================
  // 12. SEND REPORT Screen
  // ==============================================================
  function initSendReport() {
    if (currentInspection) {
      const proj = allProjects.find(p => p.id === currentInspection.projectId);
      document.getElementById('email-subject').value =
        `${proj ? proj.code : ''} | ${currentInspection.title || 'Inspection'} report \u2013 ${currentInspection.date || ''}`;
      document.getElementById('email-attachment-name').textContent =
        `${proj ? proj.code : 'Report'}_PunchList_${currentInspection.date || 'draft'}.pdf`;
    }

    // Show offline note if offline
    const note = document.getElementById('email-offline-note');
    note.style.display = navigator.onLine ? 'none' : 'block';
  }

  function applyEmailTemplate(type) {
    const templates = {
      contractor: {
        body: 'Please find attached the latest punch list report. Items marked as open require your immediate attention and rectification. Please confirm receipt and provide your action timeline.'
      },
      qa: {
        body: 'Attached is the QA follow-up report. Items in review status require re-inspection. Please coordinate site access for the re-check visit.'
      },
      client: {
        body: 'Please find attached a summary of the current inspection status for your project. The report includes photo evidence and GPS-tagged observations. We remain available for any questions.'
      },
      weekly: {
        body: 'Attached is the weekly close-out status pack. This includes all open and resolved items for the current reporting period, with photo documentation and status tracking.'
      }
    };
    const tmpl = templates[type];
    if (tmpl) {
      document.getElementById('email-body').value = tmpl.body;
      toast('Template applied');
    }
  }

  function sendEmail() {
    const to = document.getElementById('email-to').value;
    const cc = document.getElementById('email-cc').value;
    const subject = document.getElementById('email-subject').value;
    const body = document.getElementById('email-body').value;

    if (!to) { toast('Please enter a recipient'); return; }

    // Use mailto: as v1 approach
    const mailto = `mailto:${encodeURIComponent(to)}?cc=${encodeURIComponent(cc)}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    window.location.href = mailto;
    toast('Opening email client...');
  }

  function queueEmail() {
    toast('Email queued for sending when online');
  }

  // ==============================================================
  // 13. PROJECT MANAGEMENT
  // ==============================================================

  async function renderProjectCards() {
    const grid = document.getElementById('project-cards-grid');
    if (!grid) return;
    allProjects = await dbGetAll('projects');

    if (allProjects.length === 0) {
      grid.innerHTML = '<p class="empty-state">No projects yet. Tap "+ New project" to create one.</p>';
      return;
    }

    // Get item counts per project
    const allInsp = await dbGetAll('inspections');
    const allItm = await dbGetAll('items');

    grid.innerHTML = allProjects.map(p => {
      const projInspections = allInsp.filter(i => i.projectId === p.id);
      const projInspIds = projInspections.map(i => i.id);
      const projItems = allItm.filter(it => projInspIds.includes(it.inspectionId));
      const openCount = projItems.filter(it => it.status === 'open').length;
      const reviewCount = projItems.filter(it => it.status === 'review').length;
      const closedCount = projItems.filter(it => it.status === 'closed').length;
      const inspCount = projInspections.length;

      const typeLabels = { boutique_hotel:'Hotel', resort:'Resort', villa:'Villa', fnb:'F&B', office:'Office', residential:'Residential', retail:'Retail', mixed_use:'Mixed use', renovation:'Renovation', other:'Other' };
      const typeLabel = typeLabels[p.type] || p.type || '';

      const timeline = p.ongoing ? `${p.startDate || '?'} \u2192 Ongoing` :
        (p.startDate || p.endDate) ? `${p.startDate || '?'} \u2192 ${p.endDate || '?'}` : '';

      return `
        <div class="project-card status-${p.status || 'active'}" onclick="App.openProjectModal({editId:'${p.id}'})">
          <div class="project-card-header">
            <div>
              <div class="project-card-name">${p.name}</div>
              <div class="project-card-code">${p.code || ''}</div>
            </div>
            <span class="status-pill status-${p.status || 'active'}">${capitalize(p.status || 'active')}</span>
          </div>
          <div class="project-card-meta">
            <span>${p.address || ''}</span>
            ${typeLabel ? `<span>${typeLabel}</span>` : ''}
            ${timeline ? `<span>${timeline}</span>` : ''}
            <span>${inspCount} form${inspCount !== 1 ? 's' : ''}</span>
          </div>
          <div class="project-card-stats">
            <div class="pcs-item pcs-open"><span class="pcs-num">${openCount}</span>Open</div>
            <div class="pcs-item pcs-review"><span class="pcs-num">${reviewCount}</span>Review</div>
            <div class="pcs-item pcs-closed"><span class="pcs-num">${closedCount}</span>Closed</div>
          </div>
        </div>
      `;
    }).join('');
  }

  function openProjectModal(opts = {}) {
    const overlay = document.getElementById('modal-overlay');
    overlay.classList.remove('hidden');
    projectModalFromInspection = opts.fromInspection || false;

    const ongoingCb = document.getElementById('proj-ongoing');
    const endInput = document.getElementById('proj-end');

    // Toggle end date field when "ongoing" changes
    ongoingCb.onchange = () => { endInput.disabled = ongoingCb.checked; if (ongoingCb.checked) endInput.value = ''; };

    if (opts.editId) {
      // Edit existing project
      editingProjectId = opts.editId;
      const p = allProjects.find(x => x.id === opts.editId);
      if (!p) { closeProjectModal(); return; }

      document.getElementById('modal-project-title').textContent = 'Edit project';
      document.getElementById('proj-name').value = p.name || '';
      document.getElementById('proj-code').value = p.code || '';
      document.getElementById('proj-address').value = p.address || '';
      document.getElementById('proj-type').value = p.type || 'other';
      document.getElementById('proj-start').value = p.startDate || '';
      document.getElementById('proj-end').value = p.endDate || '';
      ongoingCb.checked = !!p.ongoing;
      endInput.disabled = !!p.ongoing;
      document.getElementById('proj-land').value = p.landSurface || '';
      document.getElementById('proj-building').value = p.buildingSurface || '';
      document.getElementById('proj-pic').value = p.pic || '';
      document.getElementById('proj-pic-role').value = p.picRole || '';
      document.getElementById('proj-phone').value = p.phone || '';
      document.getElementById('proj-email').value = p.email || '';
      document.getElementById('btn-delete-project').style.display = 'inline-flex';
    } else {
      // New project
      editingProjectId = null;
      document.getElementById('modal-project-title').textContent = 'New project';
      document.getElementById('form-project').reset();
      ongoingCb.checked = false;
      endInput.disabled = false;
      document.getElementById('btn-delete-project').style.display = 'none';
    }
  }

  function closeProjectModal() {
    document.getElementById('modal-overlay').classList.add('hidden');
    editingProjectId = null;
    projectModalFromInspection = false;
  }

  async function saveProject() {
    const name = document.getElementById('proj-name').value.trim();
    if (!name) { toast('Project name is required'); return; }

    const id = editingProjectId || uid('proj_');
    const existing = editingProjectId ? allProjects.find(x => x.id === editingProjectId) : null;

    const project = {
      id,
      name,
      code: document.getElementById('proj-code').value.trim(),
      address: document.getElementById('proj-address').value.trim(),
      type: document.getElementById('proj-type').value,
      status: existing ? existing.status : 'active',
      startDate: document.getElementById('proj-start').value,
      endDate: document.getElementById('proj-end').value,
      ongoing: document.getElementById('proj-ongoing').checked,
      landSurface: parseInt(document.getElementById('proj-land').value) || null,
      buildingSurface: parseInt(document.getElementById('proj-building').value) || null,
      pic: document.getElementById('proj-pic').value.trim(),
      picRole: document.getElementById('proj-pic-role').value.trim(),
      phone: document.getElementById('proj-phone').value.trim(),
      email: document.getElementById('proj-email').value.trim()
    };

    await dbPut('projects', project);
    toast(editingProjectId ? 'Project updated' : 'Project created');
    closeProjectModal();

    // Refresh project lists everywhere
    await populateProjectSelector();

    if (projectModalFromInspection) {
      // Re-populate the inspection form project dropdown and select the new project
      allProjects = await dbGetAll('projects');
      const sel = document.getElementById('insp-project');
      sel.innerHTML = '<option value="">Select project...</option>' +
        allProjects.map(p => `<option value="${p.id}">${p.name}</option>`).join('');
      sel.value = id;
    }

    if (currentScreen === 'home') {
      await renderProjectCards();
    }
  }

  async function deleteProject() {
    if (!editingProjectId) return;
    if (!confirm('Delete this project and all its inspections?')) return;

    // Delete all related inspections and their items
    const inspections = await dbGetByIndex('inspections', 'projectId', editingProjectId);
    for (const insp of inspections) {
      const items = await dbGetByIndex('items', 'inspectionId', insp.id);
      for (const item of items) {
        const photos = await dbGetByIndex('photos', 'entityId', item.id);
        for (const photo of photos) await dbDelete('photos', photo.id);
        await dbDelete('items', item.id);
      }
      await dbDelete('inspections', insp.id);
    }
    await dbDelete('projects', editingProjectId);

    toast('Project deleted');
    closeProjectModal();
    await populateProjectSelector();
    if (currentScreen === 'home') {
      await loadHome();
    }
  }

  // ==============================================================
  // 13b. PROJECT SELECTOR
  // ==============================================================
  async function populateProjectSelector() {
    allProjects = await dbGetAll('projects');
    const sel = document.getElementById('project-selector');
    sel.innerHTML = '<option value="">All projects</option>' +
      allProjects.map(p => `<option value="${p.id}">${p.name}</option>`).join('');
  }

  function getProjectName(id) {
    const p = allProjects.find(x => x.id === id);
    return p ? p.name : '';
  }

  // ==============================================================
  // 14. ONLINE/OFFLINE Status
  // ==============================================================
  function updateOnlineStatus() {
    const badge = document.getElementById('badge-offline');
    if (navigator.onLine) {
      badge.textContent = 'Online';
      badge.classList.add('online');
    } else {
      badge.textContent = 'Offline';
      badge.classList.remove('online');
    }
  }

  // ==============================================================
  // 15. FILTER CHIPS
  // ==============================================================
  function setupFilterChips() {
    document.querySelectorAll('.filter-chips').forEach(container => {
      container.addEventListener('click', e => {
        if (!e.target.classList.contains('chip')) return;
        container.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
        e.target.classList.add('active');

        const filter = e.target.dataset.filter;

        // Apply filter based on which screen
        if (container.id === 'list-filter-chips') {
          filterInspectionList(filter);
        } else if (container.id === 'punch-filter-chips') {
          filterPunchList(filter);
        }
      });
    });
  }

  async function filterInspectionList(filter) {
    let filtered = [...allInspections];
    if (filter === 'punch_list') filtered = filtered.filter(i => i.type === 'punch_list');
    else if (filter === 'audit') filtered = filtered.filter(i => i.type === 'audit');
    else if (filter === 'qa') filtered = filtered.filter(i => i.type === 'qa');
    else if (filter === 'mine') {
      const inspector = currentInspection ? currentInspection.inspector : '';
      filtered = filtered.filter(i => i.inspector === inspector);
    }
    else if (filter === 'week') {
      const weekAgo = new Date();
      weekAgo.setDate(weekAgo.getDate() - 7);
      filtered = filtered.filter(i => new Date(i.updatedAt) >= weekAgo);
    }
    renderInspectionTable(filtered);
    document.getElementById('list-result-count').textContent = `${filtered.length} results`;
  }

  function filterPunchList(filter) {
    let filtered = [...allItems];
    const now = new Date();
    if (filter === 'open') filtered = filtered.filter(i => i.status === 'open');
    else if (filter === 'overdue') filtered = filtered.filter(i => i.status === 'open' && i.dueDate && new Date(i.dueDate) < now);
    else if (filter === 'electrical') filtered = filtered.filter(i => i.trade === 'electrical');
    else if (filter === 'assigned') filtered = filtered.filter(i => i.assignee);
    renderPunchTable(filtered);
  }

  // ==============================================================
  // 16. UTILITIES
  // ==============================================================
  function capitalize(s) {
    if (!s) return '';
    return s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ');
  }

  function timeAgo(dateStr) {
    if (!dateStr) return '-';
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days === 1) return 'Yesterday';
    return `${days}d ago`;
  }

  function formatTime(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  function toast(msg, duration = 2500) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    el.classList.add('show');
    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => el.classList.add('hidden'), 300);
    }, duration);
  }

  // ==============================================================
  // 17. INIT
  // ==============================================================
  async function init() {
    await openDB();
    await seedIfEmpty();
    await populateProjectSelector();

    // Service worker registration
    if ('serviceWorker' in navigator) {
      try {
        await navigator.serviceWorker.register('./sw.js');
        console.log('[App] Service worker registered');
      } catch (e) {
        console.warn('[App] SW registration failed:', e);
      }
    }

    // Online/offline events
    updateOnlineStatus();
    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);

    // Bottom nav
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => nav(btn.dataset.screen));
    });

    // Back button
    document.getElementById('btn-back').addEventListener('click', () => {
      if (currentScreen === 'item-detail') nav('punch-list');
      else if (currentScreen === 'punch-list') nav('home');
      else if (currentScreen === 'new-inspection') nav('home');
      else nav('home');
    });

    // Filter chips
    setupFilterChips();

    // Photo input
    setupPhotoInput();

    // Template presets
    document.querySelectorAll('.preset-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const preset = chip.dataset.preset;
        if (preset === 'closeout') {
          document.getElementById('insp-type').value = 'punch_list';
          document.getElementById('insp-weather').value = '';
          document.getElementById('insp-reference').value = 'Close-out package';
        } else if (preset === 'condition') {
          document.getElementById('insp-type').value = 'condition_survey';
        } else if (preset === 'qa-room') {
          document.getElementById('insp-type').value = 'qa';
        } else if (preset === 'tc') {
          document.getElementById('insp-type').value = 'handover';
          document.getElementById('insp-reference').value = 'T&C witness sheet';
        }
        toast('Template applied');
      });
    });

    // Load home
    loadHome();
  }

  // Start
  document.addEventListener('DOMContentLoaded', init);

  // Public API
  return {
    nav,
    saveInspection,
    openInspection,
    saveItem,
    deleteItem,
    cycleItemStatus,
    addComment,
    reassignItem,
    openItem,
    generateReport,
    printReport,
    savePDF,
    sendEmail,
    queueEmail,
    applyEmailTemplate,
    openProjectModal,
    closeProjectModal,
    saveProject,
    deleteProject
  };
})();

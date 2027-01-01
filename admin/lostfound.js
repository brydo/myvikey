(function () {
  var sections = document.getElementById('sections');
  var status = document.getElementById('status');
  var batchStatus = document.getElementById('batchStatus');
  var batches = document.getElementById('batches');
  var tags = document.getElementById('tags');
  var counts = document.getElementById('counts');
  var tagFilter = document.getElementById('tagFilter');
  var batchFilter = document.getElementById('batchFilter');

  async function request(action, options) {
    options = options || {};
    options.cache = 'no-store';
    options.headers = { 'Content-Type': 'application/json', 'X-Admin-Session': sessionStorage.getItem('adminSessionToken') || '' };
    var response = await fetch('/api/lostfound-admin?action=' + action, options);
    if (!response.ok) {
      var error = await response.json();
      throw new Error(error.error || 'Request failed.');
    }
    return response;
  }
  async function refreshBatches() {
    var data = await (await request('batches')).json();
    if (sections.hidden) return;
    batches.replaceChildren();
    if (!data.batches.length) batches.textContent = 'No web-created batches yet.';
    data.batches.forEach(function (batch) {
      var item = document.createElement('li');
      item.textContent = new Date(batch.created_at).toLocaleString() + ' — ' + batch.tag_count + ' tags';
      var download = document.createElement('button');
      download.type = 'button';
      download.textContent = 'Download CSV';
      download.addEventListener('click', async function () {
        download.disabled = true;
        try {
          var response = await request('download&id=' + encodeURIComponent(batch.id));
          var blob = await response.blob();
          if (sections.hidden) return;
          var blobUrl = URL.createObjectURL(blob);
          var link = document.createElement('a');
          link.href = blobUrl;
          link.download = 'vikey-tags-' + batch.id + '.csv';
          document.body.append(link);
          link.click();
          link.remove();
          setTimeout(function () { URL.revokeObjectURL(blobUrl); }, 1000);
          status.textContent = 'CSV downloaded. Store it privately.';
        } catch (error) { status.textContent = error.message; }
        finally { download.disabled = false; }
      });
      var removeBatch = document.createElement('button');
      removeBatch.type = 'button';
      removeBatch.textContent = 'Remove saved copy';
      removeBatch.addEventListener('click', async function () {
        var confirmText = 'REMOVE ' + batch.id;
        var confirmation = window.prompt('Only continue if you have downloaded this CSV and stored it safely. This permanently deletes the saved copy of its tag list (the tags stay valid). Type ' + confirmText);
        if (confirmation !== confirmText) return;
        removeBatch.disabled = true;
        try {
          await request('removebatch', { method: 'POST', body: JSON.stringify({ id: batch.id, confirm: confirmation }) });
          if (sections.hidden) return;
          status.textContent = 'Saved batch copy removed.';
          try { await refreshBatches(); }
          catch (error) {
            if (!sections.hidden) status.textContent = 'Saved batch copy removed, but the list could not be refreshed: ' + error.message;
          }
        } catch (error) {
          if (!sections.hidden) status.textContent = 'Could not confirm removal: ' + error.message + ' Refresh the batch list before retrying.';
        }
        finally { removeBatch.disabled = false; }
      });
      item.append(download, removeBatch);
      batches.append(item);
    });
  }
  async function refreshTags() {
    var data = await (await request('tags')).json();
    var batchData = await (await request('batches')).json();
    if (sections.hidden) return;
    tags.replaceChildren();
    var currentBatch = batchFilter.value;
    batchFilter.replaceChildren();
    var allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = 'All batches';
    batchFilter.append(allOpt);
    batchData.batches.forEach(function (batch) {
      var opt = document.createElement('option');
      opt.value = String(batch.created_at);
      opt.textContent = new Date(batch.created_at).toLocaleString() + ' — ' + batch.tag_count + ' tags';
      batchFilter.append(opt);
    });
    batchFilter.value = currentBatch;
    if (batchFilter.value !== currentBatch) batchFilter.value = 'all';
    var active = data.tags.filter(function (tag) { return tag.status === 'active'; }).length;
    var unclaimed = data.tags.filter(function (tag) { return tag.status === 'unclaimed'; }).length;
    var pet = data.tags.filter(function (tag) { return tag.kind === 'pet'; }).length;
    var item = data.tags.filter(function (tag) { return tag.kind === 'item'; }).length;
    counts.textContent = 'Total: ' + data.tags.length + ' · Active: ' + active + ' · Unclaimed: ' + unclaimed + ' · Pet: ' + pet + ' · Item: ' + item;
    var visible = data.tags.filter(function (tag) { var v = tagFilter.value; if (v === 'all') return true; if (v === 'pet' || v === 'item') return tag.kind === v; return tag.status === v; });
    if (batchFilter.value !== 'all') visible = visible.filter(function (tag) { return String(tag.createdAt) === batchFilter.value; });
    if (!visible.length) { tags.textContent = 'No matching tags.'; return; }
    var groups = {};
    visible.forEach(function (tag) {
      var key = tag.createdAt || 0;
      (groups[key] = groups[key] || []).push(tag);
    });
    Object.keys(groups).sort(function (a, b) { return Number(b) - Number(a); }).forEach(function (key) {
      var groupTags = groups[key];
      var li = document.createElement('li');
      var details = document.createElement('details');
      var summary = document.createElement('summary');
      summary.textContent = 'Batch ' + new Date(Number(key)).toLocaleString() + ' — ' + groupTags.length + ' tags';
      details.append(summary);
      var innerUl = document.createElement('ul');
      groupTags.forEach(function (tag) {
        var item = document.createElement('li');
        item.textContent = tag.id + ' — ' + tag.status + (tag.kind ? ' — ' + tag.kind : '') + (tag.status === 'active' ? ': ' + (tag.name || '') : '') + (tag.createdAt ? ' — ' + new Date(tag.createdAt).toLocaleString() : '');
        if (tag.status === 'active') {
          var reset = document.createElement('button');
          reset.type = 'button';
          reset.textContent = 'Reset ' + tag.id;
          reset.addEventListener('click', async function () {
            var confirmText = 'RESET ' + tag.id;
            var confirmation = window.prompt('Return this tag to unclaimed? Its details, photo and manage link are removed, but the tag keeps working so its owner can activate it again. Type ' + confirmText);
            if (confirmation !== confirmText) return;
            reset.disabled = true;
            try {
              await request('reset', { method: 'POST', body: JSON.stringify({ id: tag.id, revision: tag.revision, confirm: confirmation }) });
              await refreshTags();
              status.textContent = 'Tag reset to unclaimed.';
            } catch (error) { status.textContent = error.message; }
            finally { reset.disabled = false; }
          });
          item.append(reset);
        }
        var remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Delete ' + tag.id;
        remove.addEventListener('click', async function () {
          var confirmText = 'DELETE ' + tag.id;
          var confirmation = window.prompt('Permanently delete this ' + tag.status + ' tag, its details, photo and manage link? Type ' + confirmText);
          if (confirmation !== confirmText) return;
          var activeConfirm = '';
          if (tag.status === 'active') {
            activeConfirm = window.prompt('This tag is ACTIVE. Type DELETE ACTIVE ' + tag.id + ' to confirm permanent deletion.');
            if (activeConfirm !== 'DELETE ACTIVE ' + tag.id) return;
          }
          remove.disabled = true;
          try {
            await request('delete', { method: 'POST', body: JSON.stringify({
              id: tag.id, revision: tag.revision, status: tag.status, confirm: confirmation, activeConfirm: activeConfirm
            }) });
            await refreshTags();
            status.textContent = 'Tag deleted.';
          } catch (error) { status.textContent = error.message; }
          finally { remove.disabled = false; }
        });
        item.append(remove);
        innerUl.append(item);
      });
      details.append(innerUl);
      li.append(details);
      tags.append(li);
    });
  }
  async function refresh(fn) {
    try { await fn(); status.textContent = ''; }
    catch (error) { status.textContent = error.message; }
  }
  document.getElementById('refreshTags').addEventListener('click', function () { refresh(refreshTags); });
  tagFilter.addEventListener('change', function () { refresh(refreshTags); });
  batchFilter.addEventListener('change', function () { refresh(refreshTags); });
  document.getElementById('refreshBatches').addEventListener('click', async function (event) {
    var button = event.currentTarget;
    button.disabled = true;
    batchStatus.textContent = 'Refreshing batches…';
    try {
      await refreshBatches();
      if (!sections.hidden) batchStatus.textContent = 'Batch list refreshed.';
    } catch (error) {
      if (!sections.hidden) batchStatus.textContent = 'Could not refresh batches: ' + error.message;
    } finally { button.disabled = false; }
  });
  document.getElementById('createBatch').addEventListener('submit', async function (event) {
    event.preventDefault();
    var count = Number(document.getElementById('count').value);
    var kind = document.getElementById('kind').value === 'item' ? 'item' : 'pet';
    if (!Number.isInteger(count) || count < 1 || count > 1000) { status.textContent = 'Choose a whole number between 1 and 1000.'; return; }
    if (!window.confirm('Create ' + count + ' ' + kind + ' tags in the live database?')) return;
    var button = event.currentTarget.querySelector('button');
    button.disabled = true;
    status.textContent = 'Creating tags…';
    try {
      var result = await (await request('create', { method: 'POST', body: JSON.stringify({ count: count, kind: kind }) })).json();
      await Promise.all([refreshBatches(), refreshTags()]);
      status.textContent = 'Created ' + result.tag_count + ' ' + kind + ' tags. Download the new CSV and save it privately.';
    } catch (error) { status.textContent = error.message + ' Check the batch list before retrying.'; }
    finally { button.disabled = false; }
  });
  document.addEventListener('admin-session-change', function (event) {
    if (event.detail.signedIn) refresh(function () { return Promise.all([refreshBatches(), refreshTags()]); });
    else { batches.replaceChildren(); tags.replaceChildren(); counts.textContent = ''; status.textContent = ''; batchStatus.textContent = ''; }
  });
  if (!sections.hidden) refresh(function () { return Promise.all([refreshBatches(), refreshTags()]); });
})();

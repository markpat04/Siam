(function () {
  var tpl = document.getElementById('dc-template');
  var app = document.getElementById('app');
  var inst = new window.Component({});
  if (!inst.state) inst.state = {};
  var handlers = [], queued = false;
  function render() {
    queued = false;
    handlers = [];
    var holder = document.createElement('div');
    holder.appendChild(tpl.content.cloneNode(true));
    window.DCCore.proc(holder, inst.renderVals(), handlers);
    // Template loops leave adjacent text nodes; merge them so morphdom pairs elements with their server-rendered twins
    // instead of shifting every later sibling (which reloads images and moves layout).
    holder.normalize();
    app.normalize();
    morphdom(app, holder, {
      childrenOnly: true,
      onBeforeElUpdated: function (from, to) {
        var t = from.tagName;
        if ((t === 'INPUT' && from.type !== 'checkbox' && from.type !== 'radio') || t === 'TEXTAREA' || t === 'SELECT') {
          if (!to.hasAttribute('value')) to.value = from.value;
        }
        if (t === 'INPUT' && (from.type === 'checkbox' || from.type === 'radio') && !to.hasAttribute('checked')) to.checked = from.checked;
        return true;
      }
    });
  }
  inst.setState = function (patch, cb) {
    var p = typeof patch === 'function' ? patch(inst.state, inst.props) : patch;
    inst.state = Object.assign({}, inst.state, p);
    if (!queued) { queued = true; Promise.resolve().then(function () { render(); if (cb) cb(); }); }
  };
  inst.forceUpdate = function () { if (!queued) { queued = true; Promise.resolve().then(render); } };
  ['click', 'change', 'input', 'submit', 'keydown'].forEach(function (ev) {
    app.addEventListener(ev, function (e) {
      var el = e.target.closest ? e.target.closest('[data-dc-' + ev + ']') : null;
      if (!el || !app.contains(el)) return;
      var fn = handlers[+el.getAttribute('data-dc-' + ev)];
      if (fn) fn(e);
    });
  });
  render();
  if (inst.componentDidMount) inst.componentDidMount();
})();

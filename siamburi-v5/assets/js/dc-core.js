/* Siamburi site runtime — renders the page template with live state.
   Template syntax: {{path}} holes, <template data-k="for" list as>, <template data-k="if" value>, onClick="{{fn}}". */
(function (root) {
  function lookup(path, scope) {
    path = path.trim();
    if (path === 'true') return true; if (path === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
    var cur = scope, ks = path.split('.');
    for (var i = 0; i < ks.length; i++) { if (cur == null) return undefined; cur = cur[ks[i]]; }
    return cur;
  }
  function interp(str, scope) {
    return str.replace(/\{\{([^}]+)\}\}/g, function (_, p) {
      var v = lookup(p, scope);
      return (v == null || typeof v === 'function' || typeof v === 'object') ? '' : String(v);
    });
  }
  function whole(str) { var m = /^\s*\{\{([^}]+)\}\}\s*$/.exec(str); return m ? m[1] : null; }
  function proc(node, scope, handlers) {
    var kids = Array.prototype.slice.call(node.childNodes);
    for (var c = 0; c < kids.length; c++) {
      var child = kids[c];
      if (child.nodeType === 3) { if (child.textContent.indexOf('{{') >= 0) child.textContent = interp(child.textContent, scope); continue; }
      if (child.nodeType !== 1) continue;
      var tag = child.tagName.toLowerCase();
      if (tag === 'template' && child.getAttribute('data-k') === 'for') {
        var list = lookup(child.getAttribute('list').replace(/[{}]/g, ''), scope) || [];
        var as = child.getAttribute('as');
        for (var i = 0; i < list.length; i++) {
          var frag = child.content.cloneNode(true);
          var sc = Object.create(scope); sc[as] = list[i]; sc.$index = i;
          proc(frag, sc, handlers);
          node.insertBefore(frag, child);
        }
        child.parentNode.removeChild(child); continue;
      }
      if (tag === 'template' && child.getAttribute('data-k') === 'if') {
        var v = lookup(child.getAttribute('value').replace(/[{}]/g, ''), scope);
        if (v) { var f2 = child.content.cloneNode(true); proc(f2, scope, handlers); node.insertBefore(f2, child); }
        child.parentNode.removeChild(child); continue;
      }
      var attrs = Array.prototype.slice.call(child.attributes);
      for (var a = 0; a < attrs.length; a++) {
        var n = attrs[a].name, val = attrs[a].value;
        if (n.indexOf('hint-') === 0) { child.removeAttribute(n); continue; }
        if (/^on[a-z]+$/i.test(n)) {
          child.removeAttribute(n);
          var p = whole(val), fn = p ? lookup(p, scope) : null;
          if (typeof fn === 'function' && handlers) { handlers.push(fn); child.setAttribute('data-dc-' + n.slice(2).toLowerCase(), String(handlers.length - 1)); }
          continue;
        }
        if (val.indexOf('{{') >= 0) {
          var w = whole(val);
          if (w !== null) {
            var vv = lookup(w, scope);
            if (vv === false || vv == null) { child.removeAttribute(n); continue; }
            child.setAttribute(n, vv === true ? '' : String(vv));
          } else child.setAttribute(n, interp(val, scope));
        }
      }
      proc(child, scope, handlers);
    }
  }
  root.DCCore = { proc: proc };
})(typeof window !== 'undefined' ? window : globalThis);

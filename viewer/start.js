// Start: draw the tree and open what the link asks for. "#<id>" opens that person on the tree; "#fan" opens
// the fan, "#fan/<id>" with that person in the middle; "#centered/<id>" is the tree centred on that person,
// "#centered/<id>/<id>" with the second person's details open; "#related/<id>/<id>" opens the chart of how
// two people are related. The link is read before the first drawing, which rewrites it.
function route(first) {
  const h = location.hash.slice(1), [view, a, b] = h.split('/').map(decodeURIComponent), who = x => (x && M.byId.get(x)) || null;
  if (first) { fitHeader(); draw(); }
  if (view !== 'related' && relDlg.open) relDlg.close();
  if (view === 'fan') showView(true, who(a) || S.base);
  else if (view === 'centered' && who(a)) {
    if (fanOn) showView(false);
    centred = S.base = who(a);
    draw();
    centerOn(S.at.get(centred), .8);
    if (who(b)) who(b) === who(a) ? select(who(b)) : goTo(who(b));
  } else if (view === 'related' && (who(a) || who(b))) { if (first) frameAll(); openRelated(who(a), who(b)); }
  else if (who(decodeURIComponent(h))) goTo(who(decodeURIComponent(h)));
  else if (first) frameAll();
}
route(true);
// A link pasted into the open page.
addEventListener('hashchange', () => route(false));

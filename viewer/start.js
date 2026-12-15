// Start: draw the tree and open what the link asks for. "#<id>" opens that person on the tree; "#fan" opens
// the fan, "#fan/<id>" with that person in the middle.
fitHeader();
draw();
{
  const h = decodeURIComponent(location.hash.slice(1)), m = /^fan(?:\/(.*))?$/.exec(h);
  if (m) showView(true, (m[1] && M.byId.get(m[1])) || S.base);
  else if (h && M.byId.get(h)) goTo(M.byId.get(h));
  else frameAll();
}

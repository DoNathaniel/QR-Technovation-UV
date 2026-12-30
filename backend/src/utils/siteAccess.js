'use strict';

// Only an assigned site may be selected. Casa Central has oversight of both
// sites; selecting San Felipe never grants access to Casa Central.
function visibleSiteCodes(assignedSites, selectedSiteID) {
  const selected = assignedSites.find(site => Number(site.ID) === Number(selectedSiteID));
  if (!selected) return [];
  if (selected.code === 'casa_central') return ['casa_central', 'san_felipe'];
  if (selected.code === 'san_felipe') return ['san_felipe'];
  return [];
}

module.exports = { visibleSiteCodes };

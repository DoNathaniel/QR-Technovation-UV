'use strict';

// Cross-site visibility requires an administrator assigned to both sites.
function visibleSiteCodes(assignedSites, selectedSiteID, role) {
  const selected = assignedSites.find(site => Number(site.ID) === Number(selectedSiteID));
  if (!selected) return [];
  if (selected.code === 'casa_central') {
    const hasBoth = assignedSites.some(site => site.code === 'san_felipe');
    return hasBoth && ['admin', 'superadmin'].includes(role)
      ? ['casa_central', 'san_felipe']
      : ['casa_central'];
  }
  if (selected.code === 'san_felipe') return ['san_felipe'];
  return [];
}

module.exports = { visibleSiteCodes };

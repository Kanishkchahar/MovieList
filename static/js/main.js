initEvents();
const initialExploreItem = getExploreRoute();
const initialPersonId = getPersonRouteId();
const initialDetailId = getDetailRouteId();
if (isMarvelTelevisionRoute()) {
  syncPageFromLocation();
} else if (initialExploreItem) {
  openExploreTitlePage(initialExploreItem, { fromRoute: true });
} else if (initialPersonId) {
  openPersonPage(initialPersonId, { fromRoute: true });
} else if (initialDetailId) {
  state.detailReturnTab = state.tab;
  openDetailPage(initialDetailId, { fromRoute: true });
} else {
  switchTabImpl(state.tab);
}
loadAll();

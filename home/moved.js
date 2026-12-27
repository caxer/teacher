// 舊網址轉到 /portal/ 底下。?參數 和 #片段 原樣帶過去：#k= 是專屬連結、#f= 是家人代碼，掉了就登不進去。
// 只轉到同一個網域；用 replace，按上一頁不會又回到這裡。
(function () {
  const to = document.currentScript.dataset.to;
  if (!/^\/portal\/(?:[a-z]+\/)?$/.test(to)) return;
  const url = to + location.search + location.hash;
  document.addEventListener('DOMContentLoaded', function () { document.querySelector('a').href = url; });
  location.replace(url);
})();

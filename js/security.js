// All app AJAX mutations carry the server-generated session token.
var csrfMeta = document.querySelector('meta[name="csrf-token"]');
$.ajaxSetup({
  dataType: 'text',
  headers: { 'X-CSRF-Token': csrfMeta ? csrfMeta.content : '' }
});

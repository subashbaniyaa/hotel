// All app AJAX mutations carry the server-generated session token.
$.ajaxSetup({
  dataType: 'text',
  headers: { 'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]')?.content || '' }
});

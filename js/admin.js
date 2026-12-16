const getTblContainer = function () {
  return $('#tableContainer');
};
const makeAlertHtml = function (msg, type) {
  return '<div class="alert alert-' + (type || 'warning') + ' alert-dismissible fade show" role="alert">' +
    $('<div>').text(msg).html() +
    '<button type="button" class="close" data-dismiss="alert"><span>&times;</span></button></div>';
};
const appendResponse = function (response) {
  getTblContainer().children('.alert').remove();
  getTblContainer().prepend(response);
};
const appendCustomerResponse = function (response) {
  $('#customerTableContainer').find('.alert').remove();
  $('#customerTableContainer').prepend(response);
};
const appendPricesResponse = function (response) {
  $('#pricesContainer').find('.alert').remove();
  $('#pricesContainer').prepend(response);
};
const getSelectedItems = function () {
  return $('#reservationDataTable tr.selected');
};
const actions = {
  confirm: function () {
    return {
      mainBtn: $('#confirm-booking'),
      modalId: $('#confirmModal'),
      modalYesBtn: $('#confirmTrue')
    };
  },
  cancel: function () {
    return {
      mainBtn: $('#cancel-booking'),
      modalId: $('#cancelModal'),
      modalYesBtn: $('#cancelTrue')
    };
  },
  deleteReservation: function () {
    return {
      mainBtn: $('#delete-booking'),
      modalId: $('#deleteReservationModal'),
      modalYesBtn: $('#deleteReservationTrue')
    };
  }
};
const getBookIdFromSelected = function () {
  let id = [];
  getSelectedItems().each(function () {
    id.push($(this).find('td').attr('data-id'));
  });
  return id;
};
const confirmReservation = function () {
  actions.confirm().mainBtn.click(function () {
    if (getSelectedItems().length === 0) {
      appendResponse(makeAlertHtml('Please select at least one reservation.', 'warning'));
      return false;
    }
    actions.confirm().modalYesBtn.prop('disabled', false);
    actions.confirm().modalId.modal('show');
    actions.confirm().modalYesBtn.off('click').click(function (e) {
      e.preventDefault();
      confirmAjaxRequest(getBookIdFromSelected());
    });
  });
};
const confirmAjaxRequest = function (selectedItems) {
  let btn = actions.confirm().modalYesBtn;
  btn.prop('disabled', true);
  $.ajax({
    url: 'app/admin/manage_reservation.php',
    type: 'post',
    data: {item: selectedItems, confirm: true}
  }).done(function (response) {
    actions.confirm().modalId.modal('hide');
    appendResponse(response);
    if (String(response).indexOf('alert-danger') === -1 && String(response).indexOf('alert-warning') === -1) {
      setTimeout(location.reload.bind(location), 2000);
    } else {
      btn.prop('disabled', false);
    }
  }).fail(function () {
    btn.prop('disabled', false);
    actions.confirm().modalId.modal('hide');
    appendResponse('<div class="alert alert-danger alert-dismissible fade show" role="alert">Network error. Could not confirm reservation(s). Please try again.<button type="button" class="close" data-dismiss="alert"><span>&times;</span></button></div>');
  });
};
const cancelReservation = function () {
  actions.cancel().mainBtn.click(function () {
    if (getSelectedItems().length === 0) {
      appendResponse(makeAlertHtml('Please select at least one reservation.', 'warning'));
      return false;
    }
    actions.cancel().modalYesBtn.prop('disabled', false);
    actions.cancel().modalId.modal('show');
    actions.cancel().modalYesBtn.off('click').click(function (e) {
      e.preventDefault();
      cancelAjaxRequest(getBookIdFromSelected());
    });
  });
};
const cancelAjaxRequest = function (selectedItems) {
  let btn = actions.cancel().modalYesBtn;
  btn.prop('disabled', true);
  $.ajax({
    url: 'app/admin/manage_reservation.php',
    type: 'post',
    data: {item: selectedItems, cancel: true}
  }).done(function (response) {
    actions.cancel().modalId.modal('hide');
    appendResponse(response);
    if (String(response).indexOf('alert-danger') === -1 && String(response).indexOf('alert-warning') === -1) {
      setTimeout(location.reload.bind(location), 2000);
    } else {
      btn.prop('disabled', false);
    }
  }).fail(function () {
    btn.prop('disabled', false);
    actions.cancel().modalId.modal('hide');
    appendResponse('<div class="alert alert-danger alert-dismissible fade show" role="alert">Network error. Could not cancel reservation(s). Please try again.<button type="button" class="close" data-dismiss="alert"><span>&times;</span></button></div>');
  });
};

const deleteReservation = function () {
  actions.deleteReservation().mainBtn.click(function () {
    if (getSelectedItems().length === 0) {
      appendResponse(makeAlertHtml('Please select at least one reservation to delete.', 'warning'));
      return false;
    }
    actions.deleteReservation().modalYesBtn.prop('disabled', false);
    actions.deleteReservation().modalId.modal('show');
    actions.deleteReservation().modalYesBtn.off('click').click(function (e) {
      e.preventDefault();
      deleteReservationAjaxRequest(getBookIdFromSelected());
    });
  });
};
const deleteReservationAjaxRequest = function (selectedItems) {
  let btn = actions.deleteReservation().modalYesBtn;
  btn.prop('disabled', true);
  $.ajax({
    url: 'app/admin/manage_reservation.php',
    type: 'post',
    data: {item: selectedItems, delete: true}
  }).done(function (response) {
    actions.deleteReservation().modalId.modal('hide');
    appendResponse(response);
    if (String(response).indexOf('alert-warning') === -1 && String(response).indexOf('There must be an error') === -1) {
      setTimeout(location.reload.bind(location), 2000);
    } else {
      btn.prop('disabled', false);
    }
  }).fail(function () {
    btn.prop('disabled', false);
    actions.deleteReservation().modalId.modal('hide');
    appendResponse('<div class="alert alert-danger alert-dismissible fade show" role="alert">Network error. Could not delete reservation(s). Please try again.<button type="button" class="close" data-dismiss="alert"><span>&times;</span></button></div>');
  });
};

const saveNote = function (bookingId, notes) {
  let btn = $('#saveNoteBtn');
  btn.prop('disabled', true);
  $.ajax({
    url: 'app/admin/manage_notes.php',
    type: 'post',
    data: {booking_id: bookingId, notes: notes}
  }).done(function (response) {
    $('#notesModal').modal('hide');
    appendResponse(response);
    if (String(response).indexOf('alert-danger') === -1) {
      setTimeout(location.reload.bind(location), 1800);
    } else {
      btn.prop('disabled', false);
    }
  }).fail(function () {
    btn.prop('disabled', false);
    $('#notesModal').modal('hide');
    appendResponse(makeAlertHtml('Failed to save note. Please try again.', 'danger'));
  });
};

const saveRoomPrices = function (deluxe, dbl, single, deluxeRooms, doubleRooms, singleRooms, deluxeDiscountPct, taxPct) {
  let btn = $('#savePricesBtn');
  btn.prop('disabled', true);
  $.ajax({
    url: 'app/admin/manage_room_prices.php',
    type: 'post',
    data: {
      deluxe: deluxe,
      double: dbl,
      single: single,
      deluxeRooms: deluxeRooms,
      doubleRooms: doubleRooms,
      singleRooms: singleRooms,
      deluxeDiscountPct: deluxeDiscountPct,
      taxPct: taxPct
    }
  }).done(function (response) {
    appendPricesResponse(response);
    if (String(response).indexOf('alert-danger') === -1) {
      setTimeout(location.reload.bind(location), 1800);
    } else {
      btn.prop('disabled', false);
    }
  }).fail(function () {
    btn.prop('disabled', false);
    appendPricesResponse(makeAlertHtml('Failed to update prices. Please try again.', 'danger'));
  });
};

const viewRSVProws = {
  tableId: null,
  viewOption: null,
  setConstruct: function (tableId, viewOption) {
    viewRSVProws.tableId = tableId;
    viewRSVProws.viewOption = viewOption;
  },
  defaultConfig: function () {
    $(viewRSVProws.tableId).DataTable({
      select: {style: 'multi'},
      'pageLength': 6
    });
  },
  main: function () {
    $(viewRSVProws.viewOption).change(function () {
      if (this.checked) {
        var val = this.value;
        var dt = $(viewRSVProws.tableId).DataTable();
        if (val === 'confirmed') {
          dt.column(8).search('^CONFIRMED$', true, false).draw();
        } else if (val === 'pending') {
          dt.column(8).search('^PENDING$', true, false).draw();
        } else if (val === 'cancelled') {
          dt.column(8).search('^CANCELLED$', true, false).draw();
        } else if (val === 'checked in') {
          dt.column(8).search('^CHECKED IN$', true, false).draw();
        } else if (val === 'checked out') {
          dt.column(8).search('^CHECKED OUT$', true, false).draw();
        } else if (val === 'expired') {
          dt.column(8).search('^EXPIRED$', true, false).draw();
        } else {
          // 'all' — just clear the search filter, never destroy the table
          dt.column(8).search('').draw();
        }
      }
    });
  }
};

$(document).ready(function () {
  // Enable Bootstrap tooltips (used for truncated Notes column)
  $('[data-toggle="tooltip"]').tooltip();

  // Persist and restore active admin section across reloads
  function activateAdminSection (target) {
    if (!target) return;
    var link = $('#adminSectionNav a[href="' + target + '"]');
    if (!link.length) {
      link = $('#adminTab a[href="' + target + '"]');
    }
    if (link.length) {
      link.tab('show');
    }
  }

  $('#adminSectionNav a[data-toggle="tab"]').on('shown.bs.tab', function (e) {
    var target = $(e.target).attr('href');
    $('#adminSectionNav a').removeClass('active');
    $(e.target).addClass('active');
    try {
      sessionStorage.setItem('adminActiveSection', target);
    } catch (err) {
      // ignore storage quota errors
    }
    if ($.fn.dataTable) {
      $.fn.dataTable.tables({visible: true, api: true}).columns.adjust();
    }
  });

  // Card footer clicks: switch to the right section and apply status filter
  $('.card-footer[href]').on('click', function (e) {
    e.preventDefault();
    var tabTarget = $(this).attr('href');
    var filter = $(this).data('filter') || '';

    activateAdminSection(tabTarget);

    if (filter && filter !== 'all') {
      var radio = $('input[type=radio][name=viewOption][value="' + filter + '"]');
      radio.prop('checked', true).trigger('change');
    } else if (filter === 'all') {
      var allRadio = $('input[type=radio][name=viewOption][value="all"]');
      allRadio.prop('checked', true).trigger('change');
    }
  });

  viewRSVProws.setConstruct('#reservationDataTable', 'input[type=radio][name=viewOption]');
  viewRSVProws.defaultConfig();
  viewRSVProws.main();
  $('#customerTable').DataTable();
  $('#reviewsTable').DataTable();
  $('#emailsTable').DataTable();

  // Restore last active section after action reload
  try {
    var savedSection = window.location.hash || sessionStorage.getItem('adminActiveSection');
    if (savedSection && savedSection !== '#overview') {
      activateAdminSection(savedSection);
    }
  } catch (err) {
    // ignore storage access errors
  }
  confirmReservation();
  cancelReservation();
  deleteReservation();

  // Watch DataTable row selection — enable Add Note only when exactly 1 row is selected
  // Bind directly on the table element (DataTables Select fires DOM events here)
  $('#reservationDataTable').on('select.dt deselect.dt', function () {
    var count = getSelectedItems().length;
    if (count === 1) {
      $('#bulk-add-note').prop('disabled', false).attr('title', 'Add note to selected reservation');
    } else {
      $('#bulk-add-note').prop('disabled', true).attr('title', 'Select exactly 1 reservation to add a note');
    }
  });

  // "Add Note" from "With selected" toolbar — exactly 1 row must be selected
  $('#bulk-add-note').on('click', function () {
    var count = getSelectedItems().length;
    if (count !== 1) {
      return; // button is disabled anyway, but guard just in case
    }
    var ids = getBookIdFromSelected();
    var remarkCell = getSelectedItems().first().find('td').eq(8);
    var currentNote = remarkCell.attr('data-note');
    if (currentNote === undefined) {
      currentNote = remarkCell.text().trim();
      if (currentNote === 'NA') currentNote = '';
    }
    $('#saveNoteBtn').prop('disabled', false);
    $('#notesBookingId').val(ids[0]);
    $('#notesTextarea').val(currentNote);
    $('#notesModal').modal('show');
  });

  // Save note button — single ID only (bulk removed)
  $('#saveNoteBtn').on('click', function () {
    let bookingId = $('#notesBookingId').val();
    let notes = $('#notesTextarea').val();
    if (!bookingId) {
      $('#notesModal').modal('hide');
      appendResponse(makeAlertHtml('Invalid booking ID.', 'danger'));
      return;
    }
    saveNote(bookingId, notes);
  });

  // Enter key inside Update Customer modal fields triggers Save Changes
  $('#editCustomerModal').on('keydown', function (e) {
    if (e.key === 'Enter' && !$(e.target).is('textarea')) {
      e.preventDefault();
      $('#saveCustomerEditBtn').trigger('click');
    }
  });

  // Save room prices, inventory, and pricing settings
  $('#savePricesBtn').on('click', function () {
    let deluxe = parseInt($('#priceDeluxe').val(), 10);
    let dbl = parseInt($('#priceDouble').val(), 10);
    let single = parseInt($('#priceSingle').val(), 10);
    let deluxeRooms = parseInt($('#roomsDeluxe').val(), 10);
    let doubleRooms = parseInt($('#roomsDouble').val(), 10);
    let singleRooms = parseInt($('#roomsSingle').val(), 10);
    let deluxeDiscountPct = parseFloat($('#deluxeDiscountPct').val());
    let taxPct = parseFloat($('#taxPct').val());
    if (isNaN(deluxe) || isNaN(dbl) || isNaN(single) || deluxe <= 0 || dbl <= 0 || single <= 0) {
      appendPricesResponse(makeAlertHtml('Please enter valid prices greater than zero.', 'danger'));
      return;
    }
    if (isNaN(deluxeRooms) || isNaN(doubleRooms) || isNaN(singleRooms) || deluxeRooms < 1 || doubleRooms < 1 || singleRooms < 1) {
      appendPricesResponse(makeAlertHtml('Please enter valid room counts (at least 1).', 'danger'));
      return;
    }
    if (isNaN(deluxeDiscountPct) || deluxeDiscountPct < 0 || deluxeDiscountPct > 90 || isNaN(taxPct) || taxPct < 0 || taxPct > 50) {
      appendPricesResponse(makeAlertHtml('Discount must be 0–90% and tax must be 0–50%.', 'danger'));
      return;
    }
    saveRoomPrices(deluxe, dbl, single, deluxeRooms, doubleRooms, singleRooms, deluxeDiscountPct, taxPct);
  });

  // ---- CUSTOMER: Edit ----
  $(document).on('click', '.edit-customer-btn', function () {
    let cid = $(this).attr('data-cid') || '';
    let fullname = $(this).attr('data-fullname') || '';
    let email = $(this).attr('data-email') || '';
    let phone = $(this).attr('data-phone') || '';
    let isAdmin = $(this).attr('data-isadmin') === '1';
    $('#saveCustomerEditBtn').prop('disabled', false);
    $('#editCustomerCid').val(cid);
    $('#editCustomerFullname').val(fullname);
    $('#editCustomerEmail').val(email);
    $('#editCustomerPhone').val(phone);
    $('#editCustomerNewPassword').val('');
    $('#editCustomerConfirmPassword').val('');
    if (isAdmin) {
      $('#editCustomerModal .modal-title').html('<i class="fas fa-user-edit mr-2"></i>Update Admin Details');
      $('#editCustomerPasswordGroup').show();
    } else {
      $('#editCustomerModal .modal-title').html('<i class="fas fa-user-edit mr-2"></i>Edit Customer');
      $('#editCustomerPasswordGroup').hide();
    }
    $('#editCustomerModal').modal('show');
  });

  $('#saveCustomerEditBtn').on('click', function () {
    let btn = $(this);
    let cid = $('#editCustomerCid').val();
    let fullname = $('#editCustomerFullname').val().trim();
    let phone = $('#editCustomerPhone').val().trim();
    let newPassword = $('#editCustomerNewPassword').val();
    let newPasswordConfirm = $('#editCustomerConfirmPassword').val();
    if (!cid || !fullname) {
      $('#editCustomerModal').modal('hide');
      appendCustomerResponse(makeAlertHtml('Name is required.', 'danger'));
      return;
    }
    if ($('#editCustomerPasswordGroup').is(':visible') && newPassword !== '') {
      if (newPassword.length < 8) {
        $('#editCustomerModal').modal('hide');
        appendCustomerResponse(makeAlertHtml('New password must be at least 8 characters.', 'danger'));
        return;
      }
      if (newPassword !== newPasswordConfirm) {
        $('#editCustomerModal').modal('hide');
        appendCustomerResponse(makeAlertHtml('New passwords do not match.', 'danger'));
        return;
      }
    }
    btn.prop('disabled', true);
    $.ajax({
      url: 'app/admin/manage_customer.php',
      type: 'post',
      data: {
        action: 'update',
        cid: cid,
        fullname: fullname,
        phone: phone,
        newPassword: newPassword,
        newPasswordConfirm: newPasswordConfirm
      }
    }).done(function (response) {
      $('#editCustomerModal').modal('hide');
      appendCustomerResponse(response);
      if (String(response).indexOf('alert-danger') === -1) {
        setTimeout(location.reload.bind(location), 1800);
      } else {
        btn.prop('disabled', false);
      }
    }).fail(function () {
      btn.prop('disabled', false);
      $('#editCustomerModal').modal('hide');
      appendCustomerResponse(makeAlertHtml('Network error. Could not update customer. Please try again.', 'danger'));
    });
  });

  // ---- CUSTOMER: Delete ----
  $(document).on('click', '.delete-customer-btn', function () {
    let cid = $(this).attr('data-cid') || '';
    let name = $(this).attr('data-name') || '';
    $('#deleteCustomerConfirmBtn').prop('disabled', false);
    $('#deleteCustomerCid').val(cid);
    $('#deleteCustomerName').text(name);
    $('#deleteCustomerModal').modal('show');
  });

  $('#deleteCustomerConfirmBtn').on('click', function () {
    let btn = $(this);
    let cid = $('#deleteCustomerCid').val();
    if (!cid) {
      $('#deleteCustomerModal').modal('hide');
      appendCustomerResponse(makeAlertHtml('Invalid customer ID.', 'danger'));
      return;
    }
    btn.prop('disabled', true);
    $.ajax({
      url: 'app/admin/manage_customer.php',
      type: 'post',
      data: {action: 'delete', cid: cid}
    }).done(function (response) {
      $('#deleteCustomerModal').modal('hide');
      appendCustomerResponse(response);
      if (String(response).indexOf('alert-danger') === -1) {
        setTimeout(location.reload.bind(location), 1800);
      } else {
        btn.prop('disabled', false);
      }
    }).fail(function () {
      btn.prop('disabled', false);
      $('#deleteCustomerModal').modal('hide');
      appendCustomerResponse(makeAlertHtml('Network error. Could not delete customer. Please try again.', 'danger'));
    });
  });

  // ---- REVIEWS: Delete ----
  $(document).on('click', '.delete-review-btn', function () {
    $('#deleteReviewConfirmBtn').prop('disabled', false);
    $('#deleteReviewId').val($(this).attr('data-review-id') || '');
    $('#deleteReviewGuest').text($(this).attr('data-guest') || '');
    $('#deleteReviewModal').modal('show');
  });

  $('#deleteReviewConfirmBtn').on('click', function () {
    let btn = $(this);
    let reviewId = $('#deleteReviewId').val();
    btn.prop('disabled', true);
    $.ajax({
      url: 'app/admin/delete_review.php',
      type: 'post',
      data: {reviewId: reviewId}
    }).done(function (response) {
      $('#deleteReviewModal').modal('hide');
      $('#reviewsTableContainer').find('.alert').remove();
      $('#reviewsTableContainer').prepend(response);
      if (String(response).indexOf('alert-danger') === -1) {
        setTimeout(location.reload.bind(location), 1800);
      } else {
        btn.prop('disabled', false);
      }
    }).fail(function () {
      btn.prop('disabled', false);
      $('#deleteReviewModal').modal('hide');
      $('#reviewsTableContainer').find('.alert').remove();
      $('#reviewsTableContainer').prepend(makeAlertHtml('Network error. Could not delete review.', 'danger'));
    });
  });

  // ---- EMAILS: Send Upcoming Check-in Reminders ----
  $('#sendRemindersBtn').on('click', function () {
    let btn = $(this);
    btn.prop('disabled', true);
    $.ajax({
      url: 'app/admin/send_reminders.php',
      type: 'post',
      data: {}
    }).done(function (response) {
      $('#emailsTableContainer').find('.alert').remove();
      $('#emailsTableContainer').prepend(response);
      if (String(response).indexOf('alert-success') !== -1) {
        setTimeout(location.reload.bind(location), 1800);
      } else {
        btn.prop('disabled', false);
      }
    }).fail(function () {
      btn.prop('disabled', false);
      $('#emailsTableContainer').find('.alert').remove();
      $('#emailsTableContainer').prepend(makeAlertHtml('Network error. Could not dispatch reminders.', 'danger'));
    });
  });
});

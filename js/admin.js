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
    $('#cancelReasonInput').val('');
    actions.cancel().modalId.modal('show');
    actions.cancel().modalYesBtn.off('click').click(function (e) {
      e.preventDefault();
      cancelAjaxRequest(getBookIdFromSelected(), $('#cancelReasonInput').val());
    });
  });
};
const cancelAjaxRequest = function (selectedItems, cancellationReason) {
  let btn = actions.cancel().modalYesBtn;
  btn.prop('disabled', true);
  $.ajax({
    url: 'app/admin/manage_reservation.php',
    type: 'post',
    data: {item: selectedItems, cancel: true, cancellationReason: cancellationReason || ''}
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
    if (String(response).indexOf('alert-danger') === -1 && String(response).indexOf('alert-warning') === -1) {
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
          dt.column(9).search('^CONFIRMED$', true, false).draw();
        } else if (val === 'pending') {
          dt.column(9).search('^PENDING$', true, false).draw();
        } else if (val === 'cancelled') {
          dt.column(9).search('^CANCELLED$', true, false).draw();
        } else if (val === 'checked in') {
          dt.column(9).search('^CHECKED IN$', true, false).draw();
        } else if (val === 'checked out') {
          dt.column(9).search('^CHECKED OUT$', true, false).draw();
        } else if (val === 'expired') {
          dt.column(9).search('^EXPIRED$', true, false).draw();
        } else if (val === 'revenue') {
          dt.column(9).search('^(CONFIRMED|CHECKED IN|CHECKED OUT)$', true, false).draw();
        } else {
          // 'all' — just clear the search filter, never destroy the table
          dt.column(9).search('').draw();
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

  // Overview KPI / chart legend / card footer clicks: switch section and apply status filter
  $(document).on('click', '.card-footer[href], .overview-nav-link[href]', function (e) {
    e.preventDefault();
    var tabTarget = $(this).attr('href');
    var filter = $(this).attr('data-filter') || '';

    activateAdminSection(tabTarget);

    if (filter === 'revenue') {
      $('input[type=radio][name=viewOption]').prop('checked', false);
      $('#reservationDataTable').DataTable().column(9).search('^(CONFIRMED|CHECKED IN|CHECKED OUT)$', true, false).draw();
    } else if (filter && filter !== 'all') {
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
  $('#roomsTable').DataTable({ pageLength: 10 });
  $('#paymentsTable').DataTable({ order: [[0, 'desc']] });
  $('#foodOrdersTable').DataTable({ order: [[0, 'desc']] });
  $('#menuItemsTable').DataTable({ pageLength: 10 });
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

  // Watch DataTable row selection — enable Remark, Check In, and Check Out when 1 eligible row is selected
  $('#reservationDataTable').on('select.dt deselect.dt', function () {
    var selected = getSelectedItems();
    var count = selected.length;
    if (count === 1) {
      var metaTd = selected.first().find('td').first();
      var rawStatus = String(metaTd.attr('data-raw-status') || '').toUpperCase();
      $('#bulk-add-note').prop('disabled', false).attr('title', 'Add note to selected reservation');
      $('#checkin-booking').prop('disabled', rawStatus !== 'CONFIRMED');
      $('#swap-room-booking').prop('disabled', rawStatus !== 'CHECKED_IN');
      $('#checkout-booking').prop('disabled', rawStatus !== 'CHECKED_IN');
    } else {
      $('#bulk-add-note').prop('disabled', true).attr('title', 'Select exactly 1 reservation to add a note');
      $('#checkin-booking').prop('disabled', true);
      $('#swap-room-booking').prop('disabled', true);
      $('#checkout-booking').prop('disabled', true);
    }
  });

  // "Add Note" from "With selected" toolbar — exactly 1 row must be selected
  $('#bulk-add-note').on('click', function () {
    var count = getSelectedItems().length;
    if (count !== 1) {
      return; // button is disabled anyway, but guard just in case
    }
    var ids = getBookIdFromSelected();
    var remarkCell = getSelectedItems().first().find('td').eq(9);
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

  // ---- FRONT-DESK: Check In ----
  $('#checkin-booking').on('click', function () {
    if (getSelectedItems().length !== 1) return;
    var metaTd = getSelectedItems().first().find('td').first();
    var bookingId = metaTd.attr('data-id');
    var email = metaTd.attr('data-email') || '';
    var rtype = metaTd.attr('data-type') || '';
    var start = metaTd.attr('data-start') || '';
    var end = metaTd.attr('data-end') || '';
    var remarkCell = getSelectedItems().first().find('td').eq(9);
    var currentNote = remarkCell.attr('data-note') || '';

    $('#checkInModalAlert').empty();
    $('#confirmCheckInBtn').prop('disabled', true);
    $('#checkInBookingId').val(bookingId);
    $('#checkInBookingNum').text(bookingId);
    $('#checkInGuestEmail').text(email);
    $('#checkInRoomType').text(rtype);
    $('#checkInStayDates').text(start + ' to ' + end);
    $('#checkInNotes').val(currentNote);
    $('#checkInAllowEarly').prop('checked', false);

    var nowCI = new Date();
    var todayIsoCI = nowCI.getFullYear() + '-' + String(nowCI.getMonth() + 1).padStart(2, '0') + '-' + String(nowCI.getDate()).padStart(2, '0');
    if (start && todayIsoCI < start) {
      $('#checkInScheduledStart').text(start);
      $('#checkInEarlyWarning').show();
    } else {
      $('#checkInEarlyWarning').hide();
    }

    $('#checkInRoomSelect').html('<option value="">Loading available rooms...</option>');
    $('#checkInModal').modal('show');

    $.getJSON('app/admin/available_rooms.php', { bookingId: bookingId })
      .done(function (data) {
        var select = $('#checkInRoomSelect').empty();
        var avail = (data && data.availableRooms) || [];
        if (avail.length === 0) {
          select.append('<option value="">No clean available ' + $('<div>').text(rtype).html() + ' rooms</option>');
          $('#checkInModalAlert').html(
            '<div class="alert alert-warning alert-dismissible fade show" role="alert">' +
            'No clean, available ' + $('<div>').text(rtype).html() + ' rooms are ready right now. ' +
            '<a href="#housekeeping" class="alert-link goto-housekeeping-link">Open Housekeeping</a> to mark a room clean.' +
            '<button type="button" class="close" data-dismiss="alert"><span>&times;</span></button></div>'
          );
          $('#confirmCheckInBtn').prop('disabled', true);
        } else {
          avail.forEach(function (rm) {
            select.append(
              $('<option></option>')
                .val(rm.room_id)
                .text('Room ' + rm.room_number + ' (Floor ' + rm.floor + ' · ' + rm.room_type + ')')
            );
          });
          $('#confirmCheckInBtn').prop('disabled', false);
        }
      })
      .fail(function () {
        $('#checkInRoomSelect').html('<option value="">Unable to load rooms</option>');
        $('#checkInModalAlert').html(makeAlertHtml('Failed to load available rooms.', 'danger'));
      });
  });

  $(document).on('click', '.goto-housekeeping-link', function (e) {
    e.preventDefault();
    $('#checkInModal').modal('hide');
    activateAdminSection('#housekeeping');
  });

  $('#confirmCheckInBtn').on('click', function () {
    var btn = $(this);
    var bookingId = $('#checkInBookingId').val();
    var roomId = $('#checkInRoomSelect').val();
    var notes = $('#checkInNotes').val();
    var allowEarly = $('#checkInAllowEarly').is(':checked');
    if (!bookingId || !roomId) {
      $('#checkInModalAlert').html(makeAlertHtml('Please select an available room to assign.', 'warning'));
      return;
    }
    btn.prop('disabled', true);
    $.ajax({
      url: 'app/admin/checkin_booking.php',
      type: 'post',
      data: { bookingId: bookingId, roomId: roomId, notes: notes, allowEarly: allowEarly ? 'true' : 'false' }
    }).done(function (response) {
      if (String(response).indexOf('alert-danger') === -1 && String(response).indexOf('alert-warning') === -1) {
        $('#checkInModal').modal('hide');
        appendResponse(response);
        setTimeout(location.reload.bind(location), 1600);
      } else {
        $('#checkInModalAlert').html(response);
        btn.prop('disabled', false);
      }
    }).fail(function () {
      btn.prop('disabled', false);
      $('#checkInModalAlert').html(makeAlertHtml('Network error while checking in.', 'danger'));
    });
  });

  // ---- FRONT-DESK: Swap Room ----
  $('#swap-room-booking').on('click', function () {
    if (getSelectedItems().length !== 1) return;
    var metaTd = getSelectedItems().first().find('td').first();
    var bookingId = metaTd.attr('data-id');
    var email = metaTd.attr('data-email') || '';
    var rtype = metaTd.attr('data-type') || '';
    var currentRoom = metaTd.attr('data-room-number') || 'Unassigned';

    $('#swapRoomModalAlert').empty();
    $('#confirmSwapRoomBtn').prop('disabled', true);
    $('#swapBookingId').val(bookingId);
    $('#swapBookingNum').text(bookingId);
    $('#swapGuestEmail').text(email);
    $('#swapRoomType').text(rtype);
    $('#swapCurrentRoom').text(currentRoom !== 'Unassigned' ? ('Room ' + currentRoom) : 'Unassigned');
    $('#swapRoomNotes').val('');
    $('#swapNewRoomSelect').html('<option value="">Loading available rooms...</option>');
    $('#swapRoomModal').modal('show');

    $.getJSON('app/admin/available_rooms.php', { bookingId: bookingId })
      .done(function (data) {
        var select = $('#swapNewRoomSelect').empty();
        var avail = ((data && data.availableRooms) || []).filter(function (rm) {
          return String(rm.room_number) !== String(currentRoom);
        });
        if (avail.length === 0) {
          select.append('<option value="">No other clean ' + $('<div>').text(rtype).html() + ' rooms available</option>');
          $('#swapRoomModalAlert').html(makeAlertHtml('No other clean, available ' + rtype + ' rooms are ready for transfer right now.', 'warning'));
          $('#confirmSwapRoomBtn').prop('disabled', true);
        } else {
          avail.forEach(function (rm) {
            select.append(
              $('<option></option>')
                .val(rm.room_id)
                .text('Room ' + rm.room_number + ' (Floor ' + rm.floor + ' · ' + rm.room_type + ')')
            );
          });
          $('#confirmSwapRoomBtn').prop('disabled', false);
        }
      })
      .fail(function () {
        $('#swapNewRoomSelect').html('<option value="">Unable to load rooms</option>');
        $('#swapRoomModalAlert').html(makeAlertHtml('Failed to load available rooms.', 'danger'));
      });
  });

  $('#confirmSwapRoomBtn').on('click', function () {
    var btn = $(this);
    var bookingId = $('#swapBookingId').val();
    var newRoomId = $('#swapNewRoomSelect').val();
    var notes = $('#swapRoomNotes').val();
    if (!bookingId || !newRoomId) {
      $('#swapRoomModalAlert').html(makeAlertHtml('Please select a destination room.', 'warning'));
      return;
    }
    btn.prop('disabled', true);
    $.ajax({
      url: 'app/admin/swap_room.php',
      type: 'post',
      data: { bookingId: bookingId, newRoomId: newRoomId, notes: notes }
    }).done(function (response) {
      if (String(response).indexOf('alert-danger') === -1) {
        $('#swapRoomModal').modal('hide');
        appendResponse(response);
        setTimeout(location.reload.bind(location), 1600);
      } else {
        $('#swapRoomModalAlert').html(response);
        btn.prop('disabled', false);
      }
    }).fail(function () {
      btn.prop('disabled', false);
      $('#swapRoomModalAlert').html(makeAlertHtml('Network error while transferring room.', 'danger'));
    });
  });

  // ---- FRONT-DESK: Check Out ----
  function syncCheckOutPaymentFields () {
    var status = $('#checkOutPaymentStatus').val();
    if (status === 'UNPAID') {
      $('#checkOutPaymentDetailsRow').hide();
    } else {
      $('#checkOutPaymentDetailsRow').show();
    }
  }

  $('#checkOutPaymentStatus').on('change', syncCheckOutPaymentFields);
  $('#checkOutExtraCharges').on('input change', function () {
    var base = parseFloat($('#checkOutBaseTotal').val() || '0') || 0;
    var extra = parseFloat($(this).val() || '0') || 0;
    $('#checkOutPaymentAmount').val((base + extra).toFixed(2));
  });

  $('#checkout-booking').on('click', function () {
    if (getSelectedItems().length !== 1) return;
    var metaTd = getSelectedItems().first().find('td').first();
    var bookingId = metaTd.attr('data-id');
    var email = metaTd.attr('data-email') || '';
    var end = metaTd.attr('data-end') || '';
    var roomNum = metaTd.attr('data-room-number') || 'Unassigned';
    var totalStr = metaTd.attr('data-total') || '0.00';
    var payStatus = String(metaTd.attr('data-payment-status') || 'UNPAID').toUpperCase();
    var remarkCell = getSelectedItems().first().find('td').eq(9);
    var currentNote = remarkCell.attr('data-note') || '';

    var now = new Date();
    var todayIso = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
    var timingHtml = '<span class="badge badge-success">On-Time Check-Out</span>';
    if (end && todayIso < end) {
      timingHtml = '<span class="badge badge-info">Early Check-Out (scheduled ' + $('<div>').text(end).html() + ')</span>';
    } else if (end && todayIso > end) {
      timingHtml = '<span class="badge badge-warning">Late Check-Out (scheduled ' + $('<div>').text(end).html() + ')</span>';
    }

    $('#checkOutModalAlert').empty();
    $('#confirmCheckOutBtn').prop('disabled', false);
    $('#checkOutBookingId').val(bookingId);
    $('#checkOutBaseTotal').val(totalStr);
    $('#checkOutBookingNum').text(bookingId);
    $('#checkOutGuestEmail').text(email);
    $('#checkOutRoomNum').text(roomNum !== 'Unassigned' ? ('Room ' + roomNum) : 'Unassigned');
    $('#checkOutScheduledEnd').text(end);
    $('#checkOutTimingBadge').html(timingHtml);
    $('#checkOutExtraCharges').val('0');
    $('#checkOutPaymentStatus').val(payStatus === 'REFUNDED' ? 'REFUNDED' : 'PAID');
    $('#checkOutPaymentMethod').val('CASH');
    $('#checkOutPaymentAmount').val(parseFloat(totalStr || '0').toFixed(2));
    $('#checkOutTransactionRef').val('');
    syncCheckOutPaymentFields();
    $('#checkOutNotes').val(currentNote);
    $('#checkOutModal').modal('show');
  });

  $('#confirmCheckOutBtn').on('click', function () {
    var btn = $(this);
    var bookingId = $('#checkOutBookingId').val();
    var extraCharges = $('#checkOutExtraCharges').val();
    var notes = $('#checkOutNotes').val();
    var paymentStatus = $('#checkOutPaymentStatus').val();
    var paymentMethod = $('#checkOutPaymentMethod').val();
    var paymentAmount = $('#checkOutPaymentAmount').val();
    var transactionRef = $('#checkOutTransactionRef').val();
    btn.prop('disabled', true);
    $.ajax({
      url: 'app/admin/checkout_booking.php',
      type: 'post',
      data: {
        bookingId: bookingId,
        extraCharges: extraCharges,
        notes: notes,
        paymentStatus: paymentStatus,
        paymentMethod: paymentMethod,
        paymentAmount: paymentAmount,
        transactionRef: transactionRef
      }
    }).done(function (response) {
      if (String(response).indexOf('alert-danger') === -1) {
        $('#checkOutModal').modal('hide');
        appendResponse(response);
        setTimeout(location.reload.bind(location), 1600);
      } else {
        $('#checkOutModalAlert').html(response);
        btn.prop('disabled', false);
      }
    }).fail(function () {
      btn.prop('disabled', false);
      $('#checkOutModalAlert').html(makeAlertHtml('Network error while checking out.', 'danger'));
    });
  });

  // ---- PAYMENTS: Record Manual Payment ----
  $('#openRecordPaymentBtn').on('click', function () {
    $('#recordPaymentAlert').empty();
    $('#confirmRecordPaymentBtn').prop('disabled', false);
    var optTotal = $('#payBookingSelect option:selected').attr('data-total') || '0.00';
    $('#payAmountInput').val(optTotal);
    $('#payStatusSelect').val('PAID');
    $('#payMethodSelect').val('CASH');
    $('#payTxnRefInput').val('');
    $('#recordPaymentModal').modal('show');
  });

  $('#payBookingSelect').on('change', function () {
    var optTotal = $(this).find('option:selected').attr('data-total') || '0.00';
    $('#payAmountInput').val(optTotal);
  });

  $('#confirmRecordPaymentBtn').on('click', function () {
    var btn = $(this);
    var bookingId = $('#payBookingSelect').val();
    var amount = $('#payAmountInput').val();
    var method = $('#payMethodSelect').val();
    var status = $('#payStatusSelect').val();
    var transactionRef = $('#payTxnRefInput').val();
    if (!bookingId) {
      $('#recordPaymentAlert').html(makeAlertHtml('Please select a reservation.', 'warning'));
      return;
    }
    btn.prop('disabled', true);
    $.ajax({
      url: 'app/admin/record_payment.php',
      type: 'post',
      data: {
        bookingId: bookingId,
        amount: amount,
        method: method,
        status: status,
        transactionRef: transactionRef
      }
    }).done(function (response) {
      if (String(response).indexOf('alert-danger') === -1) {
        $('#recordPaymentModal').modal('hide');
        $('#paymentsTableContainer').find('.alert').remove();
        $('#paymentsTableContainer').prepend(response);
        setTimeout(location.reload.bind(location), 1600);
      } else {
        $('#recordPaymentAlert').html(response);
        btn.prop('disabled', false);
      }
    }).fail(function () {
      btn.prop('disabled', false);
      $('#recordPaymentAlert').html(makeAlertHtml('Network error while recording payment.', 'danger'));
    });
  });

  // ---- HOUSEKEEPING: Update Room Status ----
  $(document).on('click', '.hk-status-btn', function () {
    var btn = $(this);
    var roomId = btn.attr('data-room-id');
    var status = btn.attr('data-status');
    btn.prop('disabled', true);
    $.ajax({
      url: 'app/admin/manage_room_status.php',
      type: 'post',
      data: { roomId: roomId, housekeepingStatus: status }
    }).done(function (response) {
      $('#housekeepingContainer').find('.alert').remove();
      $('#housekeepingContainer').prepend(response);
      if (String(response).indexOf('alert-danger') === -1) {
        setTimeout(location.reload.bind(location), 1400);
      } else {
        btn.prop('disabled', false);
      }
    }).fail(function () {
      btn.prop('disabled', false);
      $('#housekeepingContainer').find('.alert').remove();
      $('#housekeepingContainer').prepend(makeAlertHtml('Network error while updating room status.', 'danger'));
    });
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
    let deluxe = parseFloat($('#priceDeluxe').val());
    let dbl = parseFloat($('#priceDouble').val());
    let single = parseFloat($('#priceSingle').val());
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

  // ---- RESTAURANT: Helper ----
  function appendRestaurantAlert (msg, type) {
    $('#restaurantAlert').empty().prepend(makeAlertHtml(msg, type));
  }

  function parseJsonResponse (raw) {
    if (raw && typeof raw === 'object') return raw;
    if (typeof raw === 'string') {
      try { return JSON.parse(raw); } catch (e) { return null; }
    }
    return null;
  }

  function extractAjaxError (xhr, fallback) {
    let parsed = (xhr && xhr.responseJSON) || parseJsonResponse(xhr && xhr.responseText);
    return (parsed && parsed.error) || fallback;
  }

  // ---- RESTAURANT: Update Order Status / Payment ----
  $(document).on('click', '.update-food-order-btn', function () {
    let btn = $(this);
    let orderId = btn.attr('data-order-id');
    let nextStatus = btn.attr('data-status') || '';
    let nextPayment = btn.attr('data-payment-status') || '';
    if (nextStatus === 'CANCELLED' && btn.attr('data-confirmed') !== '1') {
      btn.attr('data-confirmed', '1').text('Confirm Cancel');
      setTimeout(function () {
        if (btn.attr('data-confirmed') === '1' && !btn.prop('disabled')) {
          btn.attr('data-confirmed', '0').text('Cancel');
        }
      }, 4000);
      return;
    }
    btn.prop('disabled', true);
    let payload = { orderId: orderId };
    if (nextStatus) payload.status = nextStatus;
    if (nextPayment) payload.paymentStatus = nextPayment;
    $.ajax({
      url: 'app/admin/update_food_order.php',
      type: 'post',
      dataType: 'json',
      data: payload
    }).done(function (rawRes) {
      let res = parseJsonResponse(rawRes);
      if (res && res.ok) {
        appendRestaurantAlert(res.message || ('Order #' + orderId + ' updated.'), 'success');
        setTimeout(location.reload.bind(location), 1400);
      } else {
        appendRestaurantAlert((res && res.error) || 'Could not update order.', 'danger');
        btn.prop('disabled', false);
      }
    }).fail(function (xhr) {
      btn.prop('disabled', false);
      let msg = extractAjaxError(xhr, 'Network error while updating order.');
      appendRestaurantAlert(msg, 'danger');
    });
  });

  // ---- RESTAURANT: Add / Edit Menu Item ----
  $('#addMenuItemBtn').on('click', function () {
    $('#menuItemAlert').empty();
    $('#menuItemModalTitle').html('<i class="fas fa-utensils mr-2"></i>Add Menu Item');
    $('#menuItemId').val('0');
    $('#menuItemName').val('');
    $('#menuItemCategory').val('BREAKFAST');
    $('#menuItemDescription').val('');
    $('#menuItemPrice').val('');
    $('#menuItemIsVeg').val('1');
    $('#menuItemIsAvailable').val('1');
    $('#saveMenuItemBtn').prop('disabled', false);
    $('#menuItemModal').modal('show');
  });

  $(document).on('click', '.edit-menu-item-btn', function () {
    let btn = $(this);
    $('#menuItemAlert').empty();
    $('#menuItemModalTitle').html('<i class="fas fa-edit mr-2"></i>Edit Menu Item');
    $('#menuItemId').val(btn.attr('data-item-id') || '0');
    $('#menuItemName').val(btn.attr('data-name') || '');
    $('#menuItemCategory').val(btn.attr('data-category') || 'BREAKFAST');
    $('#menuItemDescription').val(btn.attr('data-description') || '');
    $('#menuItemPrice').val(btn.attr('data-price') || '0.00');
    $('#menuItemIsVeg').val(btn.attr('data-is-veg') === '1' ? '1' : '0');
    $('#menuItemIsAvailable').val(btn.attr('data-is-available') === '0' ? '0' : '1');
    $('#saveMenuItemBtn').prop('disabled', false);
    $('#menuItemModal').modal('show');
  });

  $('#saveMenuItemBtn').on('click', function () {
    let btn = $(this);
    let name = $('#menuItemName').val().trim();
    let price = parseFloat($('#menuItemPrice').val());
    if (name.length < 2) {
      $('#menuItemAlert').html(makeAlertHtml('Dish name must be at least 2 characters.', 'warning'));
      return;
    }
    if (isNaN(price) || price < 0 || price > 100000) {
      $('#menuItemAlert').html(makeAlertHtml('Enter a valid price between Rs. 0 and Rs. 100,000.', 'warning'));
      return;
    }
    btn.prop('disabled', true);
    $.ajax({
      url: 'app/admin/save_menu_item.php',
      type: 'post',
      data: {
        itemId: $('#menuItemId').val(),
        name: name,
        category: $('#menuItemCategory').val(),
        description: $('#menuItemDescription').val().trim(),
        price: price,
        isVeg: $('#menuItemIsVeg').val(),
        isAvailable: $('#menuItemIsAvailable').val()
      }
    }).done(function (response) {
      if (String(response).indexOf('alert-success') !== -1) {
        $('#menuItemModal').modal('hide');
        $('#restaurantAlert').empty().prepend(response);
        setTimeout(location.reload.bind(location), 1400);
      } else {
        $('#menuItemAlert').html(response);
        btn.prop('disabled', false);
      }
    }).fail(function () {
      btn.prop('disabled', false);
      $('#menuItemAlert').html(makeAlertHtml('Network error while saving dish.', 'danger'));
    });
  });

  // ---- RESTAURANT: Toggle Availability ----
  $(document).on('click', '.toggle-menu-avail-btn', function () {
    let btn = $(this);
    let itemId = btn.attr('data-item-id');
    let nextAvailable = btn.attr('data-next-available');
    btn.prop('disabled', true);
    $.ajax({
      url: 'app/admin/toggle_menu_item.php',
      type: 'post',
      dataType: 'json',
      data: { itemId: itemId, isAvailable: nextAvailable }
    }).done(function (rawRes) {
      let res = parseJsonResponse(rawRes);
      if (res && res.ok && res.item) {
        let nowAvail = Number(res.item.is_available) === 1;
        btn.attr('data-next-available', nowAvail ? '0' : '1')
          .toggleClass('btn-outline-success', nowAvail)
          .toggleClass('btn-outline-secondary', !nowAvail)
          .text(nowAvail ? 'Available' : 'Sold Out')
          .prop('disabled', false);
        appendRestaurantAlert('Dish availability updated.', 'success');
      } else {
        appendRestaurantAlert((res && res.error) || 'Could not update availability.', 'danger');
        btn.prop('disabled', false);
      }
    }).fail(function (xhr) {
      btn.prop('disabled', false);
      appendRestaurantAlert(extractAjaxError(xhr, 'Network error while updating availability.'), 'danger');
    });
  });

  // ---- RESTAURANT: Delete Menu Item ----
  $(document).on('click', '.delete-menu-item-btn', function () {
    $('#deleteMenuItemConfirmBtn').prop('disabled', false);
    $('#deleteMenuItemId').val($(this).attr('data-item-id') || '');
    $('#deleteMenuItemName').text($(this).attr('data-name') || '');
    $('#deleteMenuItemModal').modal('show');
  });

  $('#deleteMenuItemConfirmBtn').on('click', function () {
    let btn = $(this);
    let itemId = $('#deleteMenuItemId').val();
    btn.prop('disabled', true);
    $.ajax({
      url: 'app/admin/delete_menu_item.php',
      type: 'post',
      dataType: 'json',
      data: { itemId: itemId }
    }).done(function (rawRes) {
      let res = parseJsonResponse(rawRes);
      $('#deleteMenuItemModal').modal('hide');
      if (res && res.ok) {
        appendRestaurantAlert('Menu item deleted. This page will reload.', 'success');
        setTimeout(location.reload.bind(location), 1200);
      } else {
        appendRestaurantAlert((res && res.error) || 'Could not delete menu item.', 'danger');
        btn.prop('disabled', false);
      }
    }).fail(function (xhr) {
      btn.prop('disabled', false);
      $('#deleteMenuItemModal').modal('hide');
      let msg = extractAjaxError(xhr, 'Network error while deleting menu item.');
      appendRestaurantAlert(msg, 'danger');
    });
  });

  // ---- LIVE NOTIFICATION BADGES ----
  (function initAdminLiveBadges () {
    let nav = $('#adminSectionNav');
    if (!nav.length) return;
    let baseTitle = document.title;
    let lastPendingRes = parseInt(nav.attr('data-pending-reservations'), 10) || 0;
    let lastPendingFood = parseInt(nav.attr('data-pending-food'), 10) || 0;
    let polling = false;

    function updateTabTitle (pRes, pFood) {
      let total = pRes + pFood;
      document.title = total > 0 ? ('(' + total + ') ' + baseTitle) : baseTitle;
    }

    function updatePendingBadge ($el, pendingCount, totalCount, badgeClass, singularLabel) {
      if (!$el.length) return;
      if (pendingCount > 0) {
        $el.removeClass('text-muted small badge-danger badge-warning badge-pill')
          .addClass('badge badge-pill ' + badgeClass)
          .attr('title', pendingCount + ' pending ' + singularLabel + (pendingCount === 1 ? '' : 's'))
          .text(String(pendingCount));
      } else {
        $el.removeClass('badge badge-pill badge-danger badge-warning')
          .addClass('text-muted small')
          .removeAttr('title')
          .text(String(totalCount));
      }
    }

    function showLiveNotice (newRes, newFood) {
      let parts = [];
      if (newRes > 0) parts.push(newRes + ' new pending reservation' + (newRes === 1 ? '' : 's'));
      if (newFood > 0) parts.push(newFood + ' new pending food order' + (newFood === 1 ? '' : 's'));
      if (!parts.length) return;
      let $box = $('#adminLiveNotice');
      let $alert = $('<div>').addClass('alert alert-info alert-dismissible fade show d-flex align-items-center justify-content-between flex-wrap mb-0 py-2');
      let $msg = $('<span>').addClass('small mr-2').text('New activity: ' + parts.join(' and ') + '.');
      let $actions = $('<span>').addClass('mt-1 mt-sm-0');
      let $refreshBtn = $('<button type="button">').addClass('btn btn-sm btn-primary mr-2').text('Refresh');
      $refreshBtn.on('click', function () { window.location.reload(); });
      let $closeBtn = $('<button type="button" class="close position-static p-0 ml-1" data-dismiss="alert" aria-label="Close"><span>&times;</span></button>');
      $actions.append($refreshBtn).append($closeBtn);
      $alert.append($msg).append($actions);
      $box.empty().append($alert).show();
    }

    function pollLiveCounts () {
      if (polling || document.visibilityState === 'hidden') return;
      polling = true;
      $.getJSON('app/admin/live_counts.php').done(function (data) {
        if (!data || !data.ok) return;
        let pRes = Number(data.pendingReservations) || 0;
        let pFood = Number(data.pendingFoodOrders) || 0;

        updatePendingBadge($('#navBadgeReservations'), pRes, Number(data.totalReservations) || 0, 'badge-danger', 'reservation');
        updatePendingBadge($('#navBadgeRestaurant'), pFood, Number(data.totalFoodOrders) || 0, 'badge-warning', 'food order');
        $('#navBadgeCustomers').text(String(Number(data.totalCustomers) || 0));
        $('#navBadgeHousekeeping').text(String(Number(data.totalRooms) || 0));
        $('#navBadgePayments').text(String(Number(data.totalPayments) || 0));
        $('#navBadgeReviews').text(String(Number(data.totalReviews) || 0));
        $('#navBadgeEmails').text(String(Number(data.totalEmailLogs) || 0));

        updateTabTitle(pRes, pFood);
        if (pRes > lastPendingRes || pFood > lastPendingFood) {
          showLiveNotice(Math.max(0, pRes - lastPendingRes), Math.max(0, pFood - lastPendingFood));
        }
        lastPendingRes = pRes;
        lastPendingFood = pFood;
      }).always(function () {
        polling = false;
      });
    }

    updateTabTitle(lastPendingRes, lastPendingFood);
    setInterval(pollLiveCounts, 10000);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') pollLiveCounts();
    });
  })();
});

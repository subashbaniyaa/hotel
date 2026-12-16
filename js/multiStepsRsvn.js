// Room prices are injected from the database; the server independently calculates totals.
let DELUXE_PER_NIGHT = (window.ROOM_PRICES && window.ROOM_PRICES.deluxe) ? Number(window.ROOM_PRICES.deluxe) : 0;
let DOUBLE_PER_NIGHT = (window.ROOM_PRICES && window.ROOM_PRICES.double) ? Number(window.ROOM_PRICES.double) : 0;
let SINGLE_PER_NIGHT = (window.ROOM_PRICES && window.ROOM_PRICES.single) ? Number(window.ROOM_PRICES.single) : 0;

const multiStepRsvnFormId = '#multiStepRsvnForm';
const multiStepRsvnformData = {
  d: function () {
    return {
      cid: $('input[name="cid"]').val(),
      start: $('input[name="startDate"]').val(),
      end: $('input[name="endDate"]').val(),
      type: $('select[name="roomType"]').val(),
      requirement: $('select[name="roomRequirement"]').val(),
      adults: $('select[name="adults"]').val(),
      children: $('select[name="children"]').val(),
      requests: $('textarea[name="specialRequests"]').val(),
      bookingToken: $('input[name="bookingToken"]').val(),
      readySubmit: $('#rsvnNextBtn').attr('readySubmit')
    };
  }
};

// rsvn multi steps
let currentTab = 0;
showTab(currentTab);

function showTab (n) {
  let x = document.getElementsByClassName('rsvnTab');
  if (!x[n]) return;
  x[n].style.display = 'block';
  if (n === 0) {
    document.getElementById('rsvnPrevBtn').style.display = 'none';
  } else {
    document.getElementById('rsvnPrevBtn').style.display = 'inline';
  }
  let policiesBtn = document.getElementById('checkinPoliciesBtn');
  if (policiesBtn) {
    policiesBtn.style.display = (n === 0) ? 'inline-block' : 'none';
  }
  let rsvnNextBtn = $('#rsvnNextBtn');
  if (n === (x.length - 1)) {
    rsvnNextBtn.text('Submit');
    rsvnNextBtn.attr('readySubmit', 'true');
    rsvnNextBtn.attr('type', 'button');
    rsvnNextBtn.attr('onclick', 'submitMultiStepRsvn()');
  } else {
    rsvnNextBtn.text('Next');
    rsvnNextBtn.attr('readySubmit', 'false');
    rsvnNextBtn.attr('type', 'button');
    rsvnNextBtn.attr('onclick', 'rsvnNextPrev(1)');
  }
  fixStepIndicator(n);
}

function submitMultiStepRsvn () {
  if (document.getElementById('rsvnNextBtn').disabled) return false;
  let canSubmit = document.getElementById('rsvnNextBtn').getAttribute('readySubmit');
  if (canSubmit !== 'true') {
    return false;
  } else {
    let d = multiStepRsvnformData.d();
    {
      let submitBtn = document.getElementById('rsvnNextBtn');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Submitting…';

      $.ajax({
        url: 'app/process_reservation.php',
        type: 'post',
        data: d
      }).done(function (response) {
        try {
          let out = (typeof response === 'string') ? JSON.parse(response) : response;
          $(multiStepRsvnFormId).find('.alert').remove();
          $(multiStepRsvnFormId).prepend(out.response);
          submitBtn.textContent = 'Submit';
          if (out.bookingToken) {
            $('input[name="bookingToken"]').val(out.bookingToken);
          }
          if (out.success !== 'true') {
            // Re-enable button so user can correct and retry
            submitBtn.disabled = false;
          } else {
            submitBtn.textContent = 'Saved';
            $(multiStepRsvnFormId).data('submitted', true);
            if (typeof window.refreshAvailabilitySummary === 'function') {
              window.refreshAvailabilitySummary(d.start, d.end);
            }
            if (!$(submitBtn.parentNode).find('.view-my-rsvn-link').length) {
              const view = document.createElement('a');
              view.href = 'index.php?booked=1#my-reservations-div';
              view.className = 'btn btn-success btn-sm ml-2 view-my-rsvn-link';
              view.textContent = 'View my reservations';
              view.addEventListener('click', function (event) {
                event.preventDefault();
                window.location.assign('index.php?booked=' + Date.now() + '#my-reservations-div');
              });
              submitBtn.parentNode.appendChild(view);
            }
          }
        } catch (e) {
          $(multiStepRsvnFormId).find('.alert').remove();
          $(multiStepRsvnFormId).prepend(typeof response === 'string' ? response : '<div class="alert alert-danger">Unexpected response from server.</div>');
          submitBtn.disabled = false;
          submitBtn.textContent = 'Submit';
        }
      }).fail(function () {
        $(multiStepRsvnFormId).find('.alert').remove();
        $(multiStepRsvnFormId).prepend(
          '<div class="alert alert-danger alert-dismissible fade show" role="alert">' +
          'A network error occurred. Please check your connection and try again.' +
          '<button type="button" class="close" data-dismiss="alert"><span>&times;</span></button></div>'
        );
        submitBtn.disabled = false;
        submitBtn.textContent = 'Submit';
      });
    }
  }
}

function fixStepIndicator (n) {
  let i;
  let x = document.getElementsByClassName('step');
  for (i = 0; i < x.length; i++) {
    x[i].className = x[i].className.replace(' active', '');
  }
  if (x[n]) x[n].className += ' active';
}

function rsvnNextPrev (n) {
  let x = document.getElementsByClassName('rsvnTab');
  if (!x[currentTab] || !x[currentTab + n]) return false;
  if (n === 1 && !validateRsvnForm()) return false;
  x[currentTab].style.display = 'none';
  currentTab = currentTab + n;
  showTab(currentTab);
}

function showRsvnError (message) {
  $(multiStepRsvnFormId).find('.alert').remove();
  const alertEl = $('<div class="alert alert-danger alert-dismissible fade show py-2 small" role="alert"></div>').text(message);
  alertEl.append('<button type="button" class="close py-1" data-dismiss="alert"><span>&times;</span></button>');
  $(multiStepRsvnFormId).prepend(alertEl);
}

function validateRsvnForm () {
  let tab = document.getElementsByClassName('rsvnTab');
  let valid = true;
  $(multiStepRsvnFormId).find('.alert').remove();
  const startValue = $('input[name="startDate"]').val();
  const endValue = $('input[name="endDate"]').val();
  if (currentTab === 0 && startValue && endValue && endValue <= startValue) {
    $('#endDate').addClass('invalid');
    showRsvnError('Check-out date must be after check-in date.');
    return false;
  }
  let inputs = tab[currentTab].getElementsByTagName('input');
  for (let i = 0; i < inputs.length; i++) {
    inputs[i].classList.remove('invalid');
    if (!inputs[i].checkValidity()) {
      inputs[i].classList.add('invalid');
      inputs[i].reportValidity();
      valid = false;
    }
  }
  if (currentTab === 0 && startValue && endValue &&
      (new Date(endValue + 'T00:00:00Z') - new Date(startValue + 'T00:00:00Z')) / 86400000 > 365) {
    $('#endDate').addClass('invalid');
    showRsvnError('A reservation cannot exceed 365 nights.');
    return false;
  }
  const requests = document.querySelector('textarea[name="specialRequests"]');
  if (currentTab === 0 && requests && !requests.checkValidity()) {
    requests.reportValidity();
    return false;
  }

  let selects = tab[currentTab].getElementsByTagName('select');
  for (let i = 0; i < selects.length; i++) {
    selects[i].classList.remove('invalid');
    if (selects[i].hasAttribute('required')) {
      if (selects[i].value === '') {
        selects[i].classList.add('invalid');
        selects[i].reportValidity();
        valid = false;
      }
    }
  }

  if (valid) {
    let _step = document.getElementsByClassName('step')[currentTab]; if (_step) _step.className += ' finish';
    new ReservationCost($('select[name="roomType"]').val(),
      $('input[name="startDate"]').val(),
      $('input[name="endDate"]').val()).displayAll();
  }
  return valid;
}

$(document).ready(function () {
  $('#startDate').on('change', function () {
    const startVal = $(this).val();
    if (!startVal) return;
    const d = new Date(startVal + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + 1);
    const minEnd = d.toISOString().slice(0, 10);
    const endEl = $('#endDate');
    endEl.attr('min', minEnd);
    if (!endEl.val() || endEl.val() <= startVal) {
      endEl.val(minEnd);
    }
  });

  $('.book-now-modal-lg').on('hidden.bs.modal', function () {
    const form = $(multiStepRsvnFormId);
    if (form.data('submitted')) {
      form.data('submitted', false);
      $('.view-my-rsvn-link').remove();
      const submitBtn = document.getElementById('rsvnNextBtn');
      if (submitBtn) submitBtn.disabled = false;
    }
    form.find('.alert').remove();
    form.find('.invalid').removeClass('invalid');
    const steps = document.getElementsByClassName('step');
    for (let i = 0; i < steps.length; i++) {
      steps[i].classList.remove('finish');
    }
    const tabs = document.getElementsByClassName('rsvnTab');
    for (let i = 0; i < tabs.length; i++) tabs[i].style.display = 'none';
    currentTab = 0;
    showTab(0);
  });
});

class ReservationCost {
  constructor (roomType, startDate, endDate) {
    let today = new Date();
    this.bookDate = today.toDateString();
    this.roomType = roomType;
    this.startDateString = startDate;
    this.endDateString = endDate;
    this.startDate = new Date(startDate + 'T00:00:00Z');
    this.endDate = new Date(endDate + 'T00:00:00Z');
  }

  priceByRoomType () {
    if (this.roomType === 'Deluxe') {
      return DELUXE_PER_NIGHT;
    }
    if (this.roomType === 'Double') {
      return DOUBLE_PER_NIGHT;
    }
    if (this.roomType === 'Single') {
      return SINGLE_PER_NIGHT;
    }
    return 0;
  }

  numNights () {
    return Math.round((this.endDate - this.startDate) / 86400000);
  }

  displayBookedDate () {
    document.getElementsByClassName('bookedDateTxt')[0].innerHTML = this.bookDate;
  }

  displayRoomPrice () {
    document.getElementsByClassName('roomPriceTxt')[0].innerHTML = this.priceByRoomType();
  }

  displayRoomType () {
    document.getElementsByClassName('roomTypeTxt')[0].innerHTML = this.roomType;
  }

  displayNumNights () {
    document.getElementsByClassName('numNightsTxt')[0].innerHTML = this.numNights().toString();
  }

  displayFromTo () {
    // Date-only inputs are calendar dates, not UTC instants to convert to local time.
    document.getElementsByClassName('fromToTxt')[0].textContent =
      this.startDateString + ' to ' + this.endDateString;
  }

  displayDiscount () {
    let el = document.getElementsByClassName('discountTxt')[0];
    let row = document.getElementsByClassName('discountRow')[0];
    if (!el) return;
    let cfg = window.HOTEL_PRICING_CONFIG || { deluxeDiscountPct: 10, taxPct: 13 };
    let base = this.numNights() * this.priceByRoomType();
    let pct = this.roomType === 'Deluxe' ? Number(cfg.deluxeDiscountPct || 0) : 0;
    let discount = Math.round((base * (pct / 100) + Number.EPSILON) * 100) / 100;
    el.textContent = discount.toFixed(2);
    if (row) {
      row.style.setProperty('display', discount > 0 ? 'flex' : 'none', 'important');
    }
  }

  displayTaxes () {
    let el = document.getElementsByClassName('taxesTxt')[0];
    if (!el) return;
    let cfg = window.HOTEL_PRICING_CONFIG || { deluxeDiscountPct: 10, taxPct: 13 };
    let base = this.numNights() * this.priceByRoomType();
    let discPct = this.roomType === 'Deluxe' ? Number(cfg.deluxeDiscountPct || 0) : 0;
    let discount = Math.round((base * (discPct / 100) + Number.EPSILON) * 100) / 100;
    let taxable = base - discount;
    let tax = Math.round((taxable * (Number(cfg.taxPct || 0) / 100) + Number.EPSILON) * 100) / 100;
    el.textContent = tax.toFixed(2);
  }

  displayTotalCost () {
    let cfg = window.HOTEL_PRICING_CONFIG || { deluxeDiscountPct: 10, taxPct: 13 };
    let base = this.numNights() * this.priceByRoomType();
    let discPct = this.roomType === 'Deluxe' ? Number(cfg.deluxeDiscountPct || 0) : 0;
    let discount = Math.round((base * (discPct / 100) + Number.EPSILON) * 100) / 100;
    let taxable = base - discount;
    let tax = Math.round((taxable * (Number(cfg.taxPct || 0) / 100) + Number.EPSILON) * 100) / 100;
    let total = Math.round((taxable + tax + Number.EPSILON) * 100) / 100;
    document.getElementsByClassName('totalTxt')[0].textContent = total.toFixed(2);
  }

  displayAll () {
    this.displayBookedDate();
    this.displayRoomType();
    this.displayRoomPrice();
    this.displayNumNights();
    this.displayFromTo();
    this.displayDiscount();
    this.displayTaxes();
    this.displayTotalCost();
  }
}

window.rsvnNextPrev = rsvnNextPrev;
window.submitMultiStepRsvn = submitMultiStepRsvn;

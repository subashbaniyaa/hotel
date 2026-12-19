'use strict';

const nodemailer = require('nodemailer');

let cachedTransporter = null;

function isSmtpConfigured () {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_HOST.trim());
}

function getTransporter () {
  if (!isSmtpConfigured()) return null;
  if (!cachedTransporter) {
    const opts = {
      host: process.env.SMTP_HOST.trim(),
      port: Number(process.env.SMTP_PORT) || 587,
      secure: process.env.SMTP_SECURE === 'true' || Number(process.env.SMTP_PORT) === 465
    };
    if (process.env.SMTP_USER && process.env.SMTP_PASS) {
      opts.auth = {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
      };
    }
    cachedTransporter = nodemailer.createTransport(opts);
  }
  return cachedTransporter;
}

function buildBookingEmailContent (eventType, { customer, booking }) {
  const guestName = customer && customer.fullname ? customer.fullname : 'Guest';
  const id = booking.id;
  const roomLine = booking.room_number ? `Assigned Room: Room ${booking.room_number}` : null;
  const staySummary = [
    `Reservation ID: #${id}`,
    `Room Type: ${booking.type}`,
    roomLine,
    `Check-in: ${booking.start} (from 3:00 PM)`,
    `Check-out: ${booking.end}`,
    `Duration: ${booking.nights} night(s)`,
    `Guests: ${booking.adults} adult(s), ${booking.children || 0} child(ren)`,
    `Total Amount: Rs. ${Number(booking.total_price || 0).toFixed(2)}`
  ].filter(Boolean).join('\n');

  switch (eventType) {
    case 'BOOKING_CREATED':
      return {
        subject: `Hotel Heritage — Reservation #${id} Received (Pending Confirmation)`,
        body:
          `Dear ${guestName},\n\n` +
          `Thank you for choosing Hotel Heritage. We have received your reservation request and it is currently awaiting confirmation from our front desk.\n\n` +
          `${staySummary}\n\n` +
          `You can view your booking status or modify your dates anytime from "View my bookings".\n\n` +
          `Warm regards,\nHotel Heritage\nTinkune, Kathmandu`
      };
    case 'BOOKING_CONFIRMED':
      return {
        subject: `Hotel Heritage — Reservation #${id} Confirmed`,
        body:
          `Dear ${guestName},\n\n` +
          `Great news! Your reservation at Hotel Heritage has been confirmed.\n\n` +
          `${staySummary}\n\n` +
          `Check-in begins at 3:00 PM. If you plan a late arrival, please let us know at info@hotelheritage.com or +977-9-876543210.\n\n` +
          `We look forward to welcoming you!\nHotel Heritage\nTinkune, Kathmandu`
      };
    case 'BOOKING_CHECKED_IN':
      return {
        subject: `Hotel Heritage — Welcome! Checked In (Reservation #${id})`,
        body:
          `Dear ${guestName},\n\n` +
          `Welcome to Hotel Heritage! You have been checked in at our front desk.\n\n` +
          `${staySummary}\n\n` +
          `We hope you enjoy a comfortable stay. Reach out to our front desk anytime if you need assistance.\n\n` +
          `Warm regards,\nHotel Heritage\nTinkune, Kathmandu`
      };
    case 'BOOKING_CHECKED_OUT':
      return {
        subject: `Hotel Heritage — Thank You for Staying With Us (Reservation #${id})`,
        body:
          `Dear ${guestName},\n\n` +
          `You have checked out from Hotel Heritage. Thank you for choosing to stay with us!\n\n` +
          `${staySummary}\n\n` +
          `We would love to hear about your experience — you can share a post-stay review anytime from "View my bookings".\n\n` +
          `Warm regards,\nHotel Heritage\nTinkune, Kathmandu`
      };
    case 'BOOKING_CANCELLED':
      return {
        subject: `Hotel Heritage — Reservation #${id} Cancelled`,
        body:
          `Dear ${guestName},\n\n` +
          `Your reservation #${id} (${booking.type} Room, ${booking.start} to ${booking.end}) has been cancelled.\n\n` +
          `If this was unexpected or you would like to rebook for another date, please visit Hotel Heritage or contact our front desk.\n\n` +
          `Warm regards,\nHotel Heritage\nTinkune, Kathmandu`
      };
    case 'BOOKING_MODIFIED':
      return {
        subject: `Hotel Heritage — Reservation #${id} Dates Updated`,
        body:
          `Dear ${guestName},\n\n` +
          `Your reservation #${id} has been updated with new stay dates and recalculated pricing.\n\n` +
          `${staySummary}\n\n` +
          `Status: ${booking.status}\n\n` +
          `Warm regards,\nHotel Heritage\nTinkune, Kathmandu`
      };
    case 'CHECKIN_REMINDER':
      return {
        subject: `Hotel Heritage — Upcoming Check-in Reminder (Reservation #${id})`,
        body:
          `Dear ${guestName},\n\n` +
          `This is a friendly reminder about your upcoming stay at Hotel Heritage.\n\n` +
          `${staySummary}\n\n` +
          `Check-in starts at 3:00 PM at Tinkune, Kathmandu. Feel free to reach out if you need airport assistance or have special requests.\n\n` +
          `See you soon!\nHotel Heritage`
      };
    case 'BOOKING_EXPIRED':
      return {
        subject: `Hotel Heritage — Reservation #${id} Expired`,
        body:
          `Dear ${guestName},\n\n` +
          `Your pending reservation #${id} (${booking.type} Room, ${booking.start} to ${booking.end}) was not confirmed before the stay dates passed and has been marked as expired.\n\n` +
          `No charges apply. Whenever you are ready to plan another visit, we would be happy to welcome you at Hotel Heritage.\n\n` +
          `Warm regards,\nHotel Heritage\nTinkune, Kathmandu`
      };
    default:
      return {
        subject: `Hotel Heritage — Update for Reservation #${id}`,
        body: `Dear ${guestName},\n\nThere is an update on your reservation #${id}.\n\n${staySummary}`
      };
  }
}

async function dispatchBookingEmail (store, eventType, { customer, booking }) {
  if (!customer || !customer.email || !booking) return null;
  const { subject, body } = buildBookingEmailContent(eventType, { customer, booking });
  let deliveryMode = 'in_app';
  let status = 'LOGGED';

  const transporter = getTransporter();
  if (transporter) {
    deliveryMode = 'smtp';
    try {
      await transporter.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to: customer.email,
        subject,
        text: body
      });
      status = 'SENT';
    } catch (err) {
      console.warn(`[Mailer] SMTP delivery failed for ${customer.email}:`, err.message);
      status = 'FAILED';
    }
  }

  return store.createEmailLog({
    cid: customer.cid,
    booking_id: booking.id,
    recipient_email: customer.email,
    event_type: eventType,
    subject,
    body,
    delivery_mode: deliveryMode,
    status
  });
}

module.exports = {
  isSmtpConfigured,
  buildBookingEmailContent,
  dispatchBookingEmail
};

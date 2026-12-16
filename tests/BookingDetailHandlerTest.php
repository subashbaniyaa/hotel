<?php
require_once __DIR__ . '/TestDatabaseCase.php';

class BookingDetailHandlerTest extends TestDatabaseCase
{
    public function testReservationStatusAndNotes(): void
    {
        $stmt = $this->db->prepare('INSERT INTO booking (cid, status) VALUES (?, ?)');
        $stmt->execute([$this->customerId, 'PENDING']);
        $id = (int) $this->db->lastInsertId();
        $handler = new BookingDetailHandler();
        $handler->confirmSelection([$id]);
        self::assertSame('CONFIRMED', $this->db->query("SELECT status FROM booking WHERE id = $id")->fetchColumn());
        self::assertTrue($handler->saveNotes($id, 'Test note'));
        $handler->cancelSelection([$id]);
        self::assertSame('CANCELLED', $this->db->query("SELECT status FROM booking WHERE id = $id")->fetchColumn());
        $handler->deleteSelection([$id]);
        self::assertFalse($this->db->query("SELECT id FROM booking WHERE id = $id")->fetchColumn());
    }

    public function testCustomerBookingsAreScopedToCustomer(): void
    {
        $stmt = $this->db->prepare('INSERT INTO booking (cid, status) VALUES (?, ?)');
        $stmt->execute([$this->customerId, 'PENDING']);
        $customer = (new CustomerHandler())->getCustomerObj($this->email);
        $bookings = (new BookingDetailHandler())->getCustomerBookings($customer);
        self::assertCount(1, $bookings);
        self::assertSame('PENDING', $bookings[0]['status']);
    }

    public function testNotesForMissingBookingDoNotReportSuccess(): void
    {
        self::assertFalse((new BookingDetailHandler())->saveNotes(2147483647, 'Missing'));
    }
}

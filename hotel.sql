CREATE TABLE IF NOT EXISTS `customer` (
  `cid` int(11) UNSIGNED NOT NULL AUTO_INCREMENT,
  `fullname` varchar(100) NOT NULL,
  `email` varchar(50) NOT NULL,
  `password` varchar(150) NOT NULL,
  `phone` varchar(25) NOT NULL DEFAULT '',
  `isadmin` tinyint(1) UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (`cid`),
  UNIQUE KEY `customer_email_uindex` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `administrator` (
  `adminId` int(11) NOT NULL AUTO_INCREMENT,
  `fullname` varchar(100) DEFAULT NULL,
  `password` varchar(100) NOT NULL,
  `email` varchar(50) NOT NULL,
  `phone` varchar(25) DEFAULT NULL,
  PRIMARY KEY (`adminId`),
  UNIQUE KEY `administrator_email_uindex` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `booking` (
  `id` int(11) UNSIGNED NOT NULL AUTO_INCREMENT,
  `cid` int(11) UNSIGNED NOT NULL,
  `status` varchar(100) DEFAULT 'pending',
  `notes` varchar(500) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `booking_customer__fk` (`cid`),
  CONSTRAINT `booking_customer__fk` FOREIGN KEY (`cid`)
    REFERENCES `customer` (`cid`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `reservation` (
  `id` int(11) UNSIGNED NOT NULL,
  `start` varchar(30) NOT NULL,
  `end` varchar(30) NOT NULL,
  `type` varchar(100) NOT NULL,
  `requirement` varchar(100) DEFAULT 'no preference',
  `adults` int(2) NOT NULL,
  `children` int(2) DEFAULT 0,
  `requests` varchar(500) DEFAULT NULL,
  `timestamp` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `hash` varchar(100) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `reservation_hash_uindex` (`hash`),
  CONSTRAINT `reservation_booking__fk` FOREIGN KEY (`id`)
    REFERENCES `booking` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `pricing` (
  `pricing_id` int(11) UNSIGNED NOT NULL AUTO_INCREMENT,
  `booking_id` int(11) UNSIGNED NOT NULL,
  `nights` int(11) NOT NULL DEFAULT 1,
  `total_price` double NOT NULL DEFAULT 0,
  `booked_date` date DEFAULT NULL,
  PRIMARY KEY (`pricing_id`),
  KEY `pricing_booking__fk` (`booking_id`),
  CONSTRAINT `pricing_booking__fk` FOREIGN KEY (`booking_id`)
    REFERENCES `booking` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `room_prices` (
  `room_type` varchar(20) NOT NULL,
  `price` decimal(10,2) NOT NULL DEFAULT 0.00,
  PRIMARY KEY (`room_type`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `room_prices` (`room_type`, `price`) VALUES
  ('deluxe', 250.00),
  ('double', 180.00),
  ('single', 150.00)
ON DUPLICATE KEY UPDATE `room_type` = VALUES(`room_type`);

-- Offline college demonstration accounts requested by the project owner.
-- Passwords are bcrypt hashes, never plaintext. Import into a fresh database.
INSERT INTO `customer` (`cid`, `fullname`, `email`, `password`, `phone`, `isadmin`) VALUES
  (1, 'Subash', 'subash@gmail.com', '$2y$10$PL42QZbLLE9/SiHKMqjF5uVK3KUywAmnpUvQNC59USPPLK8085meu', '', 1),
  (2, 'Alsan', 'alsan@gmail.com', '$2y$10$7Ahl8sbikd0NlCBtdn5EMu38izCk9sO2BoVZVrszOtq2WDs07deGy', '', 0),
  (3, 'Sushil', 'sushil@gmail.com', '$2y$10$R6mC.Uo3wTDDjovHJtORvuuupXOfFdyQ2KLbwYl8DBj62/Q4KC75i', '', 0);

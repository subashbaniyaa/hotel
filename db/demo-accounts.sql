-- Offline college demonstration accounts requested by the project owner.
-- Passwords are bcrypt hashes, never plaintext. Import into a fresh database.
INSERT INTO `customer` (`cid`, `fullname`, `email`, `password`, `phone`, `isadmin`) VALUES
  (1, 'Subash', 'subash@gmail.com', '$2y$10$PL42QZbLLE9/SiHKMqjF5uVK3KUywAmnpUvQNC59USPPLK8085meu', '', 1),
  (2, 'Alsan', 'alsan@gmail.com', '$2y$10$7Ahl8sbikd0NlCBtdn5EMu38izCk9sO2BoVZVrszOtq2WDs07deGy', '', 0),
  (3, 'Sushil', 'sushil@gmail.com', '$2y$10$R6mC.Uo3wTDDjovHJtORvuuupXOfFdyQ2KLbwYl8DBj62/Q4KC75i', '', 0);

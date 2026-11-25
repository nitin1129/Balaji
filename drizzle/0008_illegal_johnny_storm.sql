/* The step key becomes the table's primary key (it was a unique key). One statement: the trip_id
   foreign key needs an index starting with trip_id, and the table is never without its key. The same
   syntax on MySQL 8 and MariaDB 10.6. */
ALTER TABLE `seat_leg_steps` ADD PRIMARY KEY (`trip_id`, `seat_id`, `step`), DROP INDEX `seat_leg_steps_trip_seat_step_unique`;

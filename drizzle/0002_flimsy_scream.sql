ALTER TABLE `buses` ADD `is_ac` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `buses` ADD `bus_type` enum('seater','sleeper','seater_sleeper') DEFAULT 'seater' NOT NULL;--> statement-breakpoint
ALTER TABLE `buses` ADD `seat_pattern` varchar(8) DEFAULT '2+2' NOT NULL;--> statement-breakpoint
ALTER TABLE `buses` ADD `registration` varchar(20);--> statement-breakpoint
ALTER TABLE `buses` ADD `make_model` varchar(80);--> statement-breakpoint
ALTER TABLE `seats` ADD `is_double` boolean DEFAULT false NOT NULL;--> statement-breakpoint
/* Hand-written data step (MySQL 8 and MariaDB 10.6+). Existing buses get a type from the seats they have,
   and AC from the old "AC" amenity; the owner can change both on the bus page. */
UPDATE `buses` SET `is_ac` = COALESCE(JSON_CONTAINS(`amenities`, '"AC"'), 0);--> statement-breakpoint
UPDATE `buses` SET
  `bus_type` = CASE
    WHEN EXISTS (SELECT 1 FROM `seats` WHERE `seats`.`bus_id` = `buses`.`id` AND `seats`.`kind` = 'sleeper')
     AND EXISTS (SELECT 1 FROM `seats` WHERE `seats`.`bus_id` = `buses`.`id` AND `seats`.`kind` = 'seater') THEN 'seater_sleeper'
    WHEN EXISTS (SELECT 1 FROM `seats` WHERE `seats`.`bus_id` = `buses`.`id` AND `seats`.`kind` = 'sleeper') THEN 'sleeper'
    ELSE 'seater'
  END,
  `seat_pattern` = CASE
    WHEN EXISTS (SELECT 1 FROM `seats` WHERE `seats`.`bus_id` = `buses`.`id` AND `seats`.`kind` = 'sleeper') THEN '2+1'
    ELSE '2+2'
  END;--> statement-breakpoint
/* The old "main" deck is gone: its seats move to the lower deck. The old model reused grid cells across decks,
   so they go behind (below) the bus's lower-deck seats, past the last one's full footprint (a berth is two rows
   long), keeping their own arrangement. A bus with no lower-deck seats keeps its rows as they are. The derived
   table is grouped, so both servers materialise it before the update (no "same table" error). */
UPDATE `seats`
  JOIN (
    SELECT `bus_id`,
      COALESCE(GREATEST(MAX(CASE WHEN `deck` = 'lower' THEN `row` + 2 END) - MIN(CASE WHEN `deck` = 'main' THEN `row` END), 0), 0) AS `shift`
    FROM `seats`
    GROUP BY `bus_id`
  ) AS `moves` ON `moves`.`bus_id` = `seats`.`bus_id`
  SET `seats`.`deck` = 'lower', `seats`.`row` = `seats`.`row` + `moves`.`shift`
  WHERE `seats`.`deck` = 'main';--> statement-breakpoint
ALTER TABLE `seats` MODIFY COLUMN `deck` enum('lower','upper') NOT NULL;

-- Hup Island: Coco the island dog is gone (people adopt their own dogs at Penny's pet shop now:
-- 20261216-island-pets.sql). This drops everything she kept: who she knew and how well
-- (island_dog_friends), her diary (island_dog_journal), her food bowl, payee and knowledge
-- (island_dog_bowl) and the "Fed by" boards (island_dog_feeds).
--
-- It cannot be undone: back the tables up first if her history should be kept.
--
-- island_orders keeps 'treats' in its kind column, and its pay_to column: past treat pack orders
-- stay on record there, and lib/islandShop.js still confirms one quoted before the release.

DROP TABLE IF EXISTS island_dog_feeds;
DROP TABLE IF EXISTS island_dog_friends;
DROP TABLE IF EXISTS island_dog_journal;
DROP TABLE IF EXISTS island_dog_bowl;

-- MySQL dump 10.13  Distrib 8.4.3, for Win64 (x86_64)
--
-- Host: 127.0.0.1    Database: alongjogging
-- ------------------------------------------------------
-- Server version	8.4.3

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!50503 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;

--
-- Current Database: `alongjogging`
--

CREATE DATABASE /*!32312 IF NOT EXISTS*/ `alongjogging` /*!40100 DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci */ /*!80016 DEFAULT ENCRYPTION='N' */;

USE `alongjogging`;

--
-- Table structure for table `activity_post_likes`
--

DROP TABLE IF EXISTS `activity_post_likes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `activity_post_likes` (
  `like_id` int NOT NULL AUTO_INCREMENT,
  `post_id` int NOT NULL,
  `user_id` int NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`like_id`),
  UNIQUE KEY `uq_post_user_like` (`post_id`,`user_id`),
  KEY `fk_like_user` (`user_id`),
  CONSTRAINT `fk_like_post` FOREIGN KEY (`post_id`) REFERENCES `activity_posts` (`post_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_like_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `activity_post_likes`
--

LOCK TABLES `activity_post_likes` WRITE;
/*!40000 ALTER TABLE `activity_post_likes` DISABLE KEYS */;
/*!40000 ALTER TABLE `activity_post_likes` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `activity_posts`
--

DROP TABLE IF EXISTS `activity_posts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `activity_posts` (
  `post_id` int NOT NULL AUTO_INCREMENT,
  `user_id` int NOT NULL,
  `activity_id` int DEFAULT NULL,
  `route_id` int DEFAULT NULL,
  `photo_url` varchar(255) NOT NULL,
  `caption` text,
  `distance_km` decimal(6,2) DEFAULT NULL,
  `duration_minutes` int unsigned DEFAULT NULL,
  `avg_pace` varchar(20) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`post_id`),
  KEY `idx_posts_created` (`created_at`),
  KEY `idx_posts_user` (`user_id`),
  CONSTRAINT `fk_posts_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `activity_posts`
--

LOCK TABLES `activity_posts` WRITE;
/*!40000 ALTER TABLE `activity_posts` DISABLE KEYS */;
/*!40000 ALTER TABLE `activity_posts` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `advertisements`
--

DROP TABLE IF EXISTS `advertisements`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `advertisements` (
  `ad_id` int NOT NULL AUTO_INCREMENT,
  `partner_id` int DEFAULT NULL,
  `ad_title` varchar(150) NOT NULL,
  `ad_type` varchar(80) NOT NULL DEFAULT 'UMKM',
  `image_url` varchar(255) NOT NULL,
  `target_url` varchar(255) DEFAULT NULL,
  `start_date` date NOT NULL,
  `end_date` date NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `description` text,
  `media_type` varchar(10) NOT NULL DEFAULT 'image',
  PRIMARY KEY (`ad_id`),
  KEY `partner_id` (`partner_id`)
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `advertisements`
--

LOCK TABLES `advertisements` WRITE;
/*!40000 ALTER TABLE `advertisements` DISABLE KEYS */;
INSERT INTO `advertisements` VALUES (2,NULL,'Road Running','Event','/uploads/ads/ad-bd1177ee-ba72-449d-9f8a-10e939a56b68.webp',NULL,'2026-12-08','2027-01-07','2026-12-08 16:28:47','ayo daftar\r\nsekarang','image');
/*!40000 ALTER TABLE `advertisements` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `jogging_routes`
--

DROP TABLE IF EXISTS `jogging_routes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `jogging_routes` (
  `route_id` int NOT NULL AUTO_INCREMENT,
  `zone_id` int DEFAULT NULL,
  `route_name` varchar(100) NOT NULL,
  `difficulty_level` varchar(30) NOT NULL,
  `distance_km` decimal(6,2) NOT NULL DEFAULT '0.00',
  `route_path` linestring NOT NULL /*!80003 SRID 4326 */,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`route_id`),
  KEY `zone_id` (`zone_id`),
  CONSTRAINT `jogging_routes_ibfk_1` FOREIGN KEY (`zone_id`) REFERENCES `sport_zones` (`zone_id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=8 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `jogging_routes`
--

LOCK TABLES `jogging_routes` WRITE;
/*!40000 ALTER TABLE `jogging_routes` DISABLE KEYS */;
INSERT INTO `jogging_routes` VALUES (1,NULL,'Lintasan Keliling Hutan Lindung Sungailiat','Mudah / Pemula',0.00,0xE61000000102000000070000008F57901AAD865A40D72FE2904F1CFEBF1998DC78C3865A40D569F741C31BFEBFC1310947D3865A408948121DB71BFEBFB9556390E1865A40FC3F048E301CFEBFE77A5CAADF865A409F19A7708E16FEBFDD163993B2865A40ECFF82141F15FEBFA643E51DAD865A40A76D36F1FC1BFEBF,'2026-11-04 13:06:37'),(2,NULL,'Lintasan Jalan Pantai Matras','Mudah / Pemula',0.00,0xE610000001020000000A00000014D6AA8861875A407B294E481DCDFCBF4FB92EC056875A40E4C4A48150CAFCBF34FD5CA244875A4058C45B2843C6FCBF8CB5CD5934875A40F731C3ECABC2FCBFC7EDAA761B875A407398609255BEFCBF6460002216875A4006C1B72833BEFCBF746CA1EE0C875A403864A00077BDFCBF1407FF7E05875A402AA567AE78BCFCBFE35B9844F4865A40A30A4A029EB8FCBF93F05997D7865A40FA038C771BB3FCBF,'2026-11-05 01:12:01'),(3,NULL,'Lintasan Jalan Taman Sari Sungailiat','Mudah / Pemula',0.00,0xE6100000010200000008000000F17044E861875A40F51235FEDEBCFDBF97B6441163875A409B2FB8215BBEFDBF1B1B8C9866875A408D6DF1EBD1BEFDBFE56BCB3281875A40B267EE9E51BFFDBF53601FAF82875A40EE6AF1D8C7BBFDBF99547B6E67875A40042DE46330BBFDBF8771A9B763875A4086E52CF0BEBBFDBF29C2F09461875A40A3DE6E4EC1BCFDBF,'2026-11-15 15:48:57');
/*!40000 ALTER TABLE `jogging_routes` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `point_transactions`
--

DROP TABLE IF EXISTS `point_transactions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `point_transactions` (
  `point_tx_id` int NOT NULL AUTO_INCREMENT,
  `user_id` int NOT NULL,
  `type` enum('earn_quest','redeem_pos','bonus_vip','refund_points') NOT NULL,
  `points_delta` int NOT NULL,
  `reference_id` int DEFAULT NULL,
  `note` varchar(255) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`point_tx_id`),
  KEY `idx_point_tx_user` (`user_id`,`created_at`),
  CONSTRAINT `fk_point_tx_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=6 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `point_transactions`
--

LOCK TABLES `point_transactions` WRITE;
/*!40000 ALTER TABLE `point_transactions` DISABLE KEYS */;
/*!40000 ALTER TABLE `point_transactions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `pos_bookings`
--

DROP TABLE IF EXISTS `pos_bookings`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `pos_bookings` (
  `booking_id` int NOT NULL AUTO_INCREMENT,
  `user_id` int NOT NULL,
  `facility_id` int NOT NULL,
  `pos_item_id` int NOT NULL,
  `attendant_id` int DEFAULT NULL,
  `qr_code` varchar(100) NOT NULL,
  `ticket_code` varchar(40) DEFAULT NULL,
  `original_price_idr` int unsigned NOT NULL,
  `discount_idr` int unsigned NOT NULL DEFAULT '0',
  `points_used` int unsigned NOT NULL DEFAULT '0',
  `used_sub_quota` tinyint(1) NOT NULL DEFAULT '0',
  `is_vip_priority` tinyint(1) NOT NULL DEFAULT '0',
  `final_cash_idr` int unsigned NOT NULL DEFAULT '0',
  `payment_method` enum('quota','points','qris','cash','mixed') NOT NULL DEFAULT 'qris',
  `status` enum('booked','checked_in','completed','cancelled','expired') NOT NULL DEFAULT 'booked',
  `checked_in_at` datetime DEFAULT NULL,
  `completed_at` datetime DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `expires_at` datetime NOT NULL,
  PRIMARY KEY (`booking_id`),
  UNIQUE KEY `qr_code` (`qr_code`),
  UNIQUE KEY `ticket_code` (`ticket_code`),
  KEY `idx_pos_bookings_user` (`user_id`,`status`),
  KEY `idx_pos_bookings_facility` (`facility_id`,`status`),
  KEY `fk_pos_book_item` (`pos_item_id`),
  KEY `fk_pos_book_attendant` (`attendant_id`),
  CONSTRAINT `fk_pos_book_attendant` FOREIGN KEY (`attendant_id`) REFERENCES `users` (`user_id`) ON DELETE SET NULL,
  CONSTRAINT `fk_pos_book_facility` FOREIGN KEY (`facility_id`) REFERENCES `sports_facilities` (`facility_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_pos_book_item` FOREIGN KEY (`pos_item_id`) REFERENCES `pos_items` (`pos_item_id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_pos_book_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=11 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `pos_bookings`
--

LOCK TABLES `pos_bookings` WRITE;
/*!40000 ALTER TABLE `pos_bookings` DISABLE KEYS */;
INSERT INTO `pos_bookings` VALUES (7,17,8,7,NULL,'AJ-B8A1DC705493BFB5C07F842A55FCBF3B45EC',NULL,3000,0,0,0,0,3000,'qris','cancelled',NULL,NULL,'2026-12-05 08:26:51','2026-12-06 15:26:51'),(8,17,8,7,1,'AJ-D26D9597F04A8B4AF336B8422FFF8063F815','ST-D3843BB27A677159|PU-386FB587D6334319',3000,0,0,0,0,3000,'qris','completed','2026-12-05 22:53:55','2026-12-05 23:44:55','2026-12-05 08:44:38','2026-12-06 15:44:38'),(9,17,8,7,1,'AJ-539B34EFF750F213FA6F4CEEF23D5B81E0D7','ST-9A86C8F0CD1A6F17|TCLV',3000,0,0,0,0,3000,'qris','completed','2026-12-05 23:16:49','2026-12-05 23:19:44','2026-12-05 16:15:41','2026-12-06 23:15:41'),(10,17,8,7,1,'AJ-2835500F96C7994B4DA48FE4B233009ED0A7','ST-05948DB5A9A78DF2|HF2T',3000,0,0,0,0,3000,'qris','completed','2026-12-05 23:30:35','2026-12-05 23:42:58','2026-12-05 16:30:00','2026-12-06 23:30:00');
/*!40000 ALTER TABLE `pos_bookings` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `pos_items`
--

DROP TABLE IF EXISTS `pos_items`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `pos_items` (
  `pos_item_id` int NOT NULL AUTO_INCREMENT,
  `facility_id` int NOT NULL,
  `item_type` enum('storage','equipment','beverage_snack') NOT NULL,
  `name` varchar(120) NOT NULL,
  `image_url` varchar(255) DEFAULT NULL,
  `price_idr` int unsigned NOT NULL,
  `cost_price_idr` int unsigned NOT NULL DEFAULT '0',
  `stock_qty` int NOT NULL DEFAULT '0',
  `allow_point_redeem` tinyint(1) NOT NULL DEFAULT '1',
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`pos_item_id`),
  KEY `idx_pos_items_facility` (`facility_id`,`item_type`,`is_active`),
  CONSTRAINT `fk_pos_items_facility` FOREIGN KEY (`facility_id`) REFERENCES `sports_facilities` (`facility_id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=8 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `pos_items`
--

LOCK TABLES `pos_items` WRITE;
/*!40000 ALTER TABLE `pos_items` DISABLE KEYS */;
INSERT INTO `pos_items` VALUES (7,8,'storage','Penitipan barang',NULL,3000,0,0,1,1,'2026-12-05 08:26:24');
/*!40000 ALTER TABLE `pos_items` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `quests`
--

DROP TABLE IF EXISTS `quests`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `quests` (
  `quest_id` int NOT NULL AUTO_INCREMENT,
  `route_id` int DEFAULT NULL,
  `quest_title` varchar(150) NOT NULL,
  `description` text NOT NULL,
  `target_distance_km` decimal(5,2) NOT NULL DEFAULT '1.00',
  `reward_points` int NOT NULL DEFAULT '100',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`quest_id`),
  KEY `route_id` (`route_id`),
  CONSTRAINT `quests_ibfk_1` FOREIGN KEY (`route_id`) REFERENCES `jogging_routes` (`route_id`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=7 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `quests`
--

LOCK TABLES `quests` WRITE;
/*!40000 ALTER TABLE `quests` DISABLE KEYS */;
INSERT INTO `quests` VALUES (4,NULL,'Langkah Pertama','Catat satu sesi joging sejauh minimal 1 km.',1.00,50,'2026-11-30 16:24:02'),(5,NULL,'Konsisten 3 Kilometer','Selesaikan sesi joging sejauh minimal 3 km.',3.00,100,'2026-11-30 16:24:02'),(6,NULL,'Tantangan 5K','Tempuh minimal 5 km dalam satu sesi joging.',5.00,200,'2026-11-30 16:24:02');
/*!40000 ALTER TABLE `quests` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `route_checkpoints`
--

DROP TABLE IF EXISTS `route_checkpoints`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `route_checkpoints` (
  `checkpoint_id` int NOT NULL AUTO_INCREMENT,
  `route_id` int NOT NULL,
  `facility_id` int NOT NULL,
  `sequence_order` int NOT NULL,
  PRIMARY KEY (`checkpoint_id`),
  KEY `route_id` (`route_id`),
  KEY `facility_id` (`facility_id`),
  CONSTRAINT `route_checkpoints_ibfk_1` FOREIGN KEY (`route_id`) REFERENCES `jogging_routes` (`route_id`) ON DELETE CASCADE,
  CONSTRAINT `route_checkpoints_ibfk_2` FOREIGN KEY (`facility_id`) REFERENCES `sports_facilities` (`facility_id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `route_checkpoints`
--

LOCK TABLES `route_checkpoints` WRITE;
/*!40000 ALTER TABLE `route_checkpoints` DISABLE KEYS */;
/*!40000 ALTER TABLE `route_checkpoints` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `sport_zones`
--

DROP TABLE IF EXISTS `sport_zones`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `sport_zones` (
  `zone_id` int NOT NULL AUTO_INCREMENT,
  `zone_name` varchar(100) NOT NULL,
  `zone_description` text,
  `boundary` polygon NOT NULL /*!80003 SRID 4326 */,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`zone_id`)
) ENGINE=InnoDB AUTO_INCREMENT=6 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `sport_zones`
--

LOCK TABLES `sport_zones` WRITE;
/*!40000 ALTER TABLE `sport_zones` DISABLE KEYS */;
INSERT INTO `sport_zones` VALUES (1,'Kawasan Stadion Orom Sungailiat','Pusat fasilitas olahraga utama dan lapangan sepak bola di Sungailiat.',0xE610000001030000000100000009000000735250E58E875A409901B73888E9FDBF735250E58E875A40A03960850AE5FDBF2F6B90B67D875A404F2D808BDDE4FDBFC13BAF1A7C875A404A3E6EC2BEE5FDBFE756BF337A875A4098F2F4743AE6FDBFA3DA2A8F74875A40350DDCFB17E6FDBFCE4C29BC73875A409B18BE043EE7FDBF13D3F8F57E875A40728B4F2B96E7FDBF735250E58E875A409901B73888E9FDBF,'2026-11-04 12:30:22'),(2,'Kawasan Lapangan Bina Satria','Lapangan Atletik di Sungailiat.',0xE6100000010300000001000000060000008CB1C767D5865A40297ECCE01324FEBF5A60E4ADBC865A40F36AA535A223FEBF71EED6D8BD865A401131E822F11FFEBFEA93E152C3865A40B4C39630D91DFEBF7FF5CC20D8865A4025F797EC241EFEBF8CB1C767D5865A40297ECCE01324FEBF,'2026-11-15 15:37:14'),(3,'Kawasan Lapangan Setia','Tempat Penyewaan Arena Olahraga Futsal dan Fitnes di Sungailiat',0xE6100000010300000001000000080000006CB7A2D9CB855A40869D4FEAD8AAFDBF202D0025CE855A4085E3505F2DAFFDBF2EC71577C9855A4018190DB85BAFFDBF048827E5BF855A400BA1FD151DAEFDBF982A5052BF855A40212C3C7236ACFDBF197D8613C0855A408CDDEE18D0ABFDBF00F42A3AC0855A404214867839ABFDBF6CB7A2D9CB855A40869D4FEAD8AAFDBF,'2026-11-15 15:44:48');
/*!40000 ALTER TABLE `sport_zones` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `sports_facilities`
--

DROP TABLE IF EXISTS `sports_facilities`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `sports_facilities` (
  `facility_id` int NOT NULL AUTO_INCREMENT,
  `zone_id` int DEFAULT NULL,
  `facility_name` varchar(100) NOT NULL,
  `category` varchar(50) NOT NULL,
  `address` varchar(150) NOT NULL,
  `location` point NOT NULL /*!80003 SRID 4326 */,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `is_operational` tinyint(1) NOT NULL DEFAULT '1',
  PRIMARY KEY (`facility_id`),
  KEY `fk_facility_zone` (`zone_id`),
  CONSTRAINT `fk_facility_zone` FOREIGN KEY (`zone_id`) REFERENCES `sport_zones` (`zone_id`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=9 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `sports_facilities`
--

LOCK TABLES `sports_facilities` WRITE;
/*!40000 ALTER TABLE `sports_facilities` DISABLE KEYS */;
INSERT INTO `sports_facilities` VALUES (1,NULL,'Mushola AL-MULK Orom','Fasilitas Ibadah','Kawasan Stadion Orom Sungailiat',0xE6100000010100000040A0522E7B875A40BDD72CEAF7E5FDBF,'2026-11-04 12:43:17',1),(2,NULL,'WC Kawasan Pantai Matras','Fasilitas Umum','Kawasan Pantai Matras',0xE61000000101000000366B8D41EE865A408CB244D6EFB5FCBF,'2026-11-05 01:14:28',1),(3,NULL,'WC Mushola Kawasan Pantai Matras','Fasilitas Umum','Kawasan Pantai Matras',0xE610000001010000005B5A0CF152875A40B5A2AB154FC8FCBF,'2026-11-05 01:15:57',1),(8,NULL,'AlongPoint 1 Matras','alongpoint','Jalan Pantai Matras',0xE610000001010000001BECF25256875A40B02B1CF79CCAFCBF,'2026-12-05 07:44:37',1);
/*!40000 ALTER TABLE `sports_facilities` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `subscription_plans`
--

DROP TABLE IF EXISTS `subscription_plans`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `subscription_plans` (
  `plan_id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(100) NOT NULL,
  `price_idr` int unsigned NOT NULL DEFAULT '22000',
  `duration_days` int unsigned NOT NULL DEFAULT '30',
  `trial_days` int unsigned NOT NULL DEFAULT '4',
  `free_storage_quota` int unsigned NOT NULL DEFAULT '6',
  `equipment_discount_pct` decimal(5,2) NOT NULL DEFAULT '25.00',
  `ad_mode` enum('standard','banner_only') NOT NULL DEFAULT 'banner_only',
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`plan_id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `subscription_plans`
--

LOCK TABLES `subscription_plans` WRITE;
/*!40000 ALTER TABLE `subscription_plans` DISABLE KEYS */;
INSERT INTO `subscription_plans` VALUES (1,'Member VIP Bulanan',22000,30,4,6,25.00,'banner_only',1,'2026-11-25 02:25:20','2026-11-25 02:42:08');
/*!40000 ALTER TABLE `subscription_plans` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `user_activities`
--

DROP TABLE IF EXISTS `user_activities`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_activities` (
  `activity_id` int NOT NULL AUTO_INCREMENT,
  `user_id` int NOT NULL,
  `activity_type` enum('CHECKIN','JOGGING') NOT NULL,
  `target_id` int NOT NULL,
  `description` text,
  `rating` int DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`activity_id`),
  KEY `user_id` (`user_id`),
  CONSTRAINT `user_activities_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=22 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `user_activities`
--

LOCK TABLES `user_activities` WRITE;
/*!40000 ALTER TABLE `user_activities` DISABLE KEYS */;
INSERT INTO `user_activities` VALUES (1,1,'JOGGING',2,'Luar biasa! Lintasan bersih, udaranya sejuk, dan fasilitas air minum berfungsi dengan baik.',5,'2026-11-04 13:46:17'),(19,17,'CHECKIN',7,'booking_cancelled',NULL,'2026-12-05 08:44:33'),(20,17,'CHECKIN',9,'pos_deposit_items:tas dan kunci motor',NULL,'2026-12-05 16:16:49'),(21,17,'CHECKIN',10,'pos_deposit_items:tas dan sepatu',NULL,'2026-12-05 16:30:35');
/*!40000 ALTER TABLE `user_activities` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `user_subscriptions`
--

DROP TABLE IF EXISTS `user_subscriptions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_subscriptions` (
  `subscription_id` int NOT NULL AUTO_INCREMENT,
  `user_id` int NOT NULL,
  `plan_id` int NOT NULL,
  `status` enum('trial','active','expired','cancelled') NOT NULL DEFAULT 'trial',
  `payment_method` enum('qris','cash','trial_promo') NOT NULL DEFAULT 'qris',
  `amount_paid_idr` int unsigned NOT NULL DEFAULT '0',
  `quota_granted` int unsigned NOT NULL DEFAULT '6',
  `discount_pct_snapshot` decimal(5,2) NOT NULL DEFAULT '25.00',
  `remaining_storage_quota` int unsigned NOT NULL DEFAULT '6',
  `starts_at` datetime NOT NULL,
  `ends_at` datetime NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`subscription_id`),
  KEY `idx_user_sub_status` (`user_id`,`status`,`ends_at`),
  KEY `fk_user_sub_plan` (`plan_id`),
  CONSTRAINT `fk_user_sub_plan` FOREIGN KEY (`plan_id`) REFERENCES `subscription_plans` (`plan_id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_user_sub_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `user_subscriptions`
--

LOCK TABLES `user_subscriptions` WRITE;
/*!40000 ALTER TABLE `user_subscriptions` DISABLE KEYS */;
/*!40000 ALTER TABLE `user_subscriptions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `users`
--

DROP TABLE IF EXISTS `users`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `users` (
  `user_id` int NOT NULL AUTO_INCREMENT,
  `full_name` varchar(100) NOT NULL,
  `username` varchar(30) DEFAULT NULL,
  `email` varchar(100) NOT NULL,
  `role` enum('ADMIN','WARGA','ATTENDANT') NOT NULL DEFAULT 'WARGA',
  `point_balance` int unsigned NOT NULL DEFAULT '0',
  `profile_title` varchar(100) DEFAULT NULL,
  `profile_photo_url` varchar(255) DEFAULT NULL,
  `vip_badge_active` tinyint(1) NOT NULL DEFAULT '0',
  `trial_used` tinyint(1) NOT NULL DEFAULT '0',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `password_hash` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`user_id`),
  UNIQUE KEY `email` (`email`),
  UNIQUE KEY `uq_users_username` (`username`)
) ENGINE=InnoDB AUTO_INCREMENT=21 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `users`
--

LOCK TABLES `users` WRITE;
/*!40000 ALTER TABLE `users` DISABLE KEYS */;
INSERT INTO `users` VALUES (1,'Admin Billi','pelari1','admin@jogging.com','ADMIN',0,NULL,NULL,0,0,'2026-11-04 12:16:34','$2b$12$g2nsi4dx1Bm9M2wiz12QleZWDYPdCkjHlXBoAQljC1dyMGuco/L7G'),(2,'Sabilli','pelari2','sabilli@gmail.com','WARGA',0,NULL,NULL,0,0,'2026-11-04 12:16:34',NULL),(3,'Maulana','pelari3','maulana@gmail.com','WARGA',0,NULL,NULL,0,0,'2026-11-04 12:16:34',NULL),(7,'sabilli','pelari7','sabilli12@gmail.com','WARGA',0,NULL,NULL,0,0,'2026-11-19 02:28:53','$2a$12$RTISgRAezunQPOZHapKCvurRnuzpLKPUlfPaQ3i8Mm8LQBGj8Na5O'),(15,'Pelari Demo','pelari15','pelari.demo@alongjogging.local','WARGA',0,NULL,NULL,0,0,'2026-11-30 16:40:57','$2b$12$FtsPunJtWg9PF4ZlsuuUSe8uIy8xyFJUDp61hCrUmFM6ZsIQ9q9Oi'),(17,'sabilli','pelari17','sabilli123@gmail.com','WARGA',0,NULL,NULL,0,0,'2026-12-01 15:45:10','$2b$12$2XdvYqqWoCcAdXO2jeVcfup6Iw9OG.azJeNwWCSKVLqOxCHn5PcrG'),(18,'AlongJogging Demo Admin','demo_admin','demo.admin@alongjogging.test','ADMIN',0,NULL,NULL,0,0,'2026-12-09 04:33:04','$2b$12$JgtzshgWXfLTs9wIHFWi1.TeSZScw/t55Bhc31YEa/ieSNb8k7i92'),(19,'AlongJogging Demo Warga','demo_warga','demo.warga@alongjogging.test','WARGA',0,NULL,NULL,0,0,'2026-12-09 04:33:04','$2b$12$JgtzshgWXfLTs9wIHFWi1.TeSZScw/t55Bhc31YEa/ieSNb8k7i92'),(20,'AlongJogging Demo Petugas','demo_petugas','demo.petugas@alongjogging.test','ATTENDANT',0,NULL,NULL,0,0,'2026-12-09 04:33:04','$2b$12$JgtzshgWXfLTs9wIHFWi1.TeSZScw/t55Bhc31YEa/ieSNb8k7i92');
/*!40000 ALTER TABLE `users` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Dumping events for database 'alongjogging'
--

--
-- Dumping routines for database 'alongjogging'
--
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

-- Dump completed on 2026-12-09 11:33:13

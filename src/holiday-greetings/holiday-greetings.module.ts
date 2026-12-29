import { Module } from '@nestjs/common';
import { NotificationsModule } from 'src/notification/notifications.module';
import { FilesService } from 'src/files/files.service';
import { HolidayGreetingsService } from './holiday-greetings.service';
import { HolidayGreetingsController } from './holiday-greetings.controller';

/** 🎄 Messages de fêtes automatiques (Noël, Nouvel An…) */
@Module({
  imports: [NotificationsModule],
  controllers: [HolidayGreetingsController],
  providers: [HolidayGreetingsService, FilesService],
})
export class HolidayGreetingsModule {}

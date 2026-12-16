import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { UserSettingsEntity } from 'src/users/entities/user-settings.entity';

export type PreferenceKey = 'followNewProduct' | 'followNewReel' | 'followPromotion';

/**
 * Lit les préférences de notifications depuis la table EXISTANTE `user_settings`.
 * (La lecture/écriture pour l'utilisateur passe par les routes existantes
 *  GET /users/settings/get et PATCH /users/settings.)
 */
@Injectable()
export class NotificationPreferenceService {
  constructor(
    @InjectRepository(UserSettingsEntity)
    private readonly settingsRepo: Repository<UserSettingsEntity>,
  ) {}

  /**
   * Parmi `userIds`, renvoie ceux qui ACCEPTENT une notification `key`
   * (interrupteur push maître activé ET la préférence de suivi activée).
   * Absence de ligne user_settings = tout accepté par défaut.
   */
  async filterUsersAccepting(userIds: string[], key: PreferenceKey): Promise<string[]> {
    const unique = [...new Set((userIds || []).filter(Boolean))];
    if (!unique.length) return [];
    const rows = await this.settingsRepo.find({ where: { userId: In(unique) } });
    const byUser = new Map(rows.map((s) => [s.userId, s]));
    return unique.filter((uid) => {
      const s = byUser.get(uid);
      if (!s) return true; // pas de réglages enregistrés → accepté
      if (s.pushNotifications === false) return false; // push coupé globalement
      return (s as any)[key] !== false; // préférence de suivi activée
    });
  }
}

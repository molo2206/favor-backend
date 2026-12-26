// src/order-expedition/order-expedition.subscriber.ts
import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntitySubscriberInterface, UpdateEvent } from 'typeorm';
import { Shipment } from 'src/shipment/entity/shipment.entity';
import { PackageDetails } from 'src/shipment/entity/package-details.entity';
import { OrderExpeditionService } from './order-expedition.service';

/**
 * 📦 Écoute les shipments des groupes d'expédition :
 *  • avant mise à jour : refuse le départ tant qu'un vendeur du groupe est attendu ;
 *  • après mise à jour (prix, poids, statut) : reporte les frais d'expédition sur le groupe et la commande.
 */
@Injectable()
export class OrderExpeditionSubscriber implements EntitySubscriberInterface {
  private readonly logger = new Logger(OrderExpeditionSubscriber.name);

  constructor(
    @InjectDataSource() dataSource: DataSource,
    private readonly expedition: OrderExpeditionService,
  ) {
    dataSource.subscribers.push(this);
  }

  async beforeUpdate(event: UpdateEvent<any>): Promise<void> {
    if (event.metadata?.target !== Shipment) return;
    const entity: any = event.entity;
    const before: any = event.databaseEntity;
    if (!entity?.id || !entity.status || entity.status === before?.status) return;
    // ⛔ Erreur volontaire : la mise à jour du shipment est annulée
    await this.expedition.assertCanDepart(event.manager, entity.id, entity.status);
  }

  async afterUpdate(event: UpdateEvent<any>): Promise<void> {
    try {
      const target = event.metadata?.target;
      const entity: any = event.entity;
      if (target === Shipment && entity?.id) {
        await this.expedition.syncFromShipment(event.manager, entity.id);
      } else if (target === PackageDetails && entity?.id) {
        const sh = await event.manager.findOne(Shipment, { where: { package: { id: entity.id } } as any });
        if (sh) await this.expedition.syncFromShipment(event.manager, sh.id);
      }
    } catch (e: any) {
      this.logger.warn(`Synchronisation de l'expédition: ${e?.message}`);
    }
  }
}

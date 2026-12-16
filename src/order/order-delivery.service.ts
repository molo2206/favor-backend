import {
    Injectable,
    Logger,
    NotFoundException,
    BadRequestException,
    ConflictException,
    Inject,
    forwardRef,
    ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';

import { OrderDeliveryAssignment } from './entities/order-delivery-assignment.entity';
import { OrderEntity } from './entities/order.entity';
import { UserEntity } from 'src/users/entities/user.entity';
import { AssignmentStatus } from './enum/assignment-status.enum';
import { OrderStatus } from './enum/order.status.enum';
import { UserRole } from 'src/users/enum/user-role-enum';
import { I18nService } from 'src/libs/common/src';
import { NotificationsService } from 'src/notification/notifications.service';
import { NotificationsGateway } from 'src/notification/notifications.gateway';
import { NotificationHelper } from 'src/notification/utils/notification.helper';
import { PushNotificationHelper } from 'src/users/utility/helpers/push-notification.helper';
import { SubOrderEntity } from 'src/sub-order/entities/sub-order.entity';
import { SubOrderItemEntity } from 'src/sub-order-item/entities/sub-order-item.entity';
import { PaymentStatus } from 'src/transaction/enum/payment.status.enum';
import { GeneratePin } from 'src/users/utility/helpers/GeneratePin.util';
import { NotificationType } from 'src/notification/type/notification.type';
import { SELLER_CHANNELS } from 'src/notification/utils/platform-channel';
import { GoogleService } from 'src/Course et Taxi/google-maps/google-maps.service';
import { BranchDeliveryService } from './branch-delivery.service';

@Injectable()
export class OrderDeliveryService {
    private readonly logger = new Logger(OrderDeliveryService.name);

    constructor(
        @InjectRepository(OrderDeliveryAssignment)
        private readonly assignmentRepo: Repository<OrderDeliveryAssignment>,

        @InjectRepository(OrderEntity)
        private readonly orderRepo: Repository<OrderEntity>,

        @InjectRepository(UserEntity)
        private readonly userRepo: Repository<UserEntity>,

        private readonly i18n: I18nService,
        private readonly notificationsService: NotificationsService,

        @Inject(forwardRef(() => NotificationsGateway))
        private readonly notificationsGateway: NotificationsGateway,

        private readonly notificationHelpers: NotificationHelper,
        private readonly pushNotificationHelper: PushNotificationHelper,

        private readonly googleService: GoogleService,

        // ✅ Livreurs par branche : un admin ne peut affecter qu'un livreur de la branche de la commande
        @Inject(forwardRef(() => BranchDeliveryService))
        private readonly branchDelivery: BranchDeliveryService,
    ) { }

    // ============================================================
    // 🔧 HELPER : QueryBuilder avec TOUTES les relations de la commande
    // ============================================================
    private buildAssignmentQuery(alias: string = 'assignment') {
        return this.assignmentRepo
            .createQueryBuilder(alias)
            .leftJoinAndSelect(`${alias}.order`, 'order')
            .leftJoinAndSelect('order.user', 'user')
            .leftJoinAndSelect('order.addressUser', 'addressUser')
            .leftJoinAndSelect('addressUser.country', 'addressCountry')
            .leftJoinAndSelect('addressUser.city', 'addressCity')
            .leftJoinAndSelect('order.orderItems', 'orderItem')
            .leftJoinAndSelect('orderItem.product', 'product')
            .leftJoinAndSelect('product.company', 'productCompany')
            .leftJoinAndSelect('product.category', 'productCategory')
            .leftJoinAndSelect('product.measure', 'productMeasure')
            .leftJoinAndSelect('order.subOrders', 'subOrder')
            .leftJoinAndSelect('subOrder.items', 'subOrderItem')
            .leftJoinAndSelect('subOrderItem.product', 'subOrderProduct')
            .leftJoinAndSelect('subOrderProduct.company', 'subOrderProductCompany')
            .leftJoinAndSelect('subOrderProduct.category', 'subOrderProductCategory')
            .leftJoinAndSelect('subOrderProduct.measure', 'subOrderProductMeasure')
            .leftJoinAndSelect('subOrder.company', 'subOrderCompany')
            .leftJoinAndSelect('subOrderCompany.city', 'subOrderCompanyCity')
            .leftJoinAndSelect(`${alias}.deliver`, 'deliver')
            .leftJoinAndSelect(`${alias}.assignedBy`, 'assignedBy');
    }

    async processOrderNotifications(
        finalOrder: OrderEntity,
        user: UserEntity,
        order: OrderEntity,
        lang: string = 'fr',
        deliverId?: string,
        deliverName?: string,
        deliverPhone?: string,
        ownerId?: string,
    ): Promise<void> {
        try {
            let imageUrl: string | undefined;
            if (finalOrder.orderItems?.length) {
                const firstItem = finalOrder.orderItems[0];
                if (firstItem.product?.images?.length) imageUrl = firstItem.product.images[0].url;
                else if (firstItem.product?.image) imageUrl = firstItem.product.image;
            }

            // ============================================================
            // 🔥 1. NOTIFICATION AU CLIENT
            // ============================================================
            const hasClientPhone = user.phone && user.phone.trim() !== '';

            const clientOptions: any = {
                userId: user.id,
                pushTitle: await this.i18n.translate('client.delivery_assigned.push_title', lang),
                pushBody: await this.i18n.translate('client.delivery_assigned.push_body', lang, {
                    invoiceNumber: order.invoiceNumber,
                }),
                pushData: { entity: 'ORDER', entityId: finalOrder.id },
                imageUrl,
            };

            if (hasClientPhone) {
                clientOptions.phoneNumber = user.phone;
                clientOptions.smsBody = await this.i18n.translate('client.delivery_assigned.sms_body', lang, {
                    invoiceNumber: order.invoiceNumber,
                });
            }

            await this.pushNotificationHelper.sendAll(clientOptions);

            await this.notificationHelpers.sendNotification(
                this.notificationsService,
                user.id,
                NotificationType.ORDER_CREATED,
                lang,
                {
                    invoiceNumber: finalOrder.invoiceNumber,
                    totalAmount: finalOrder.totalAmount,
                    currency: finalOrder.currency,
                },
                'ORDER',
                finalOrder.id,
            );

            this.logger.log(`✅ [processOrderNotifications] Client notifié: ${user.id}`);

            // ============================================================
            // 🔥 2. NOTIFICATION AU LIVREUR
            // ============================================================
            if (deliverId) {
                try {
                    const deliver = await this.userRepo.findOne({ where: { id: deliverId } });
                    const hasDeliverPhone = deliver?.phone && deliver.phone.trim() !== '';

                    const deliverOptions: any = {
                        userId: deliverId,
                        pushTitle: await this.i18n.translate('deliver.delivery_assigned.push_title', lang),
                        pushBody: await this.i18n.translate('deliver.delivery_assigned.push_body', lang, {
                            invoiceNumber: order.invoiceNumber,
                            clientName: user.fullName || user.phone || '',
                            address: order.addressUser?.address || '',
                        }),
                        pushData: {
                            action: 'DELIVERY_ASSIGNED',
                            audience: 'deliverer',
                            entity: 'ORDER',
                            entityId: finalOrder.id,
                            orderId: finalOrder.id,
                        },
                        imageUrl,
                    };

                    if (hasDeliverPhone) {
                        deliverOptions.phoneNumber = deliver!.phone;
                        deliverOptions.smsBody = await this.i18n.translate('deliver.delivery_assigned.sms_body', lang, {
                            invoiceNumber: order.invoiceNumber,
                            clientName: user.fullName || user.phone || '',
                            address: order.addressUser?.address || '',
                        });
                    }

                    await this.pushNotificationHelper.sendAll(deliverOptions);

                    await this.notificationHelpers.sendNotification(
                        this.notificationsService,
                        deliverId,
                        NotificationType.ORDER_CREATED,
                        lang,
                        {
                            invoiceNumber: finalOrder.invoiceNumber,
                            totalAmount: finalOrder.totalAmount,
                            currency: finalOrder.currency,
                        },
                        'ORDER',
                        finalOrder.id,
                    );

                    this.logger.log(`✅ [processOrderNotifications] Livreur notifié: ${deliverId}`);
                } catch (err: any) {
                    this.logger.warn(`⚠️ Erreur notification livreur: ${err.message}`);
                }
            }

            // ============================================================
            // 🔥 3. NOTIFICATION AU PROPRIÉTAIRE
            // ============================================================
            if (ownerId) {
                try {
                    const owner = await this.userRepo.findOne({ where: { id: ownerId } });
                    const hasOwnerPhone = owner?.phone && owner.phone.trim() !== '';

                    const ownerOptions: any = {
                        userId: ownerId,
                        pushTitle: await this.i18n.translate('owner.delivery_assigned.push_title', lang),
                        pushBody: await this.i18n.translate('owner.delivery_assigned.push_body', lang, {
                            invoiceNumber: order.invoiceNumber,
                            deliverName: deliverName || '',
                            clientName: user.fullName || user.phone || '',
                        }),
                        pushData: {
                            action: 'DELIVERY_ASSIGNED',
                            audience: 'vendor',
                            entity: 'ORDER',
                            entityId: finalOrder.id,
                            orderId: finalOrder.id,
                        },
                        imageUrl,
                        // ✅ App vendeur (favorSeller), pas l'app client
                        pushChannels: SELLER_CHANNELS,
                    };

                    if (hasOwnerPhone) {
                        ownerOptions.phoneNumber = owner!.phone;
                        ownerOptions.smsBody = await this.i18n.translate('owner.delivery_assigned.sms_body', lang, {
                            invoiceNumber: order.invoiceNumber,
                            deliverName: deliverName || '',
                            clientName: user.fullName || user.phone || '',
                        });
                    }

                    await this.pushNotificationHelper.sendAll(ownerOptions);

                    await this.notificationHelpers.sendNotification(
                        this.notificationsService,
                        ownerId,
                        NotificationType.ORDER_CREATED,
                        lang,
                        {
                            invoiceNumber: finalOrder.invoiceNumber,
                            totalAmount: finalOrder.totalAmount,
                            currency: finalOrder.currency,
                        },
                        'ORDER',
                        finalOrder.id,
                    );

                    this.logger.log(`✅ [processOrderNotifications] Propriétaire notifié: ${ownerId}`);
                } catch (err: any) {
                    this.logger.warn(`⚠️ Erreur notification propriétaire: ${err.message}`);
                }
            }

            this.logger.log('✅ [processOrderNotifications] Terminé');
        } catch (error) {
            console.error('❌ Erreur dans processOrderNotifications:', error);
        }
    }

    // ============================================================
    // 🔍 VÉRIFIER SI UNE AFFECTATION ACTIVE EXISTE POUR UN ORDER
    // ============================================================
    async findAssignmentByOrderId(orderId: string): Promise<OrderDeliveryAssignment | null> {
        this.logger.log(`🔍 [findAssignmentByOrderId] Recherche pour orderId = ${orderId}`);

        const assignment = await this.assignmentRepo.findOne({
            where: {
                orderId,
                isActive: true,
            },
        });

        if (assignment) {
            this.logger.log(`✅ Affectation trouvée : ${assignment.id} (status: ${assignment.status})`);
        } else {
            this.logger.warn(`❌ Aucune affectation active pour ${orderId}`);
        }

        return assignment;
    }
    // ============================================================
    // 📦 AFFECTER UN LIVREUR À UNE COMMANDE
    // ============================================================
    async assignDeliveryToOrder(
        orderId: string,
        deliverId: string,
        assignedById: string,
        lang: string = 'fr',
    ) {
        this.logger.log('========================================');
        this.logger.log(`📦 ASSIGN DELIVERY - DÉBUT`);
        this.logger.log(`   orderId    = ${orderId}`);
        this.logger.log(`   deliverId  = ${deliverId}`);
        this.logger.log(`   assignedBy = ${assignedById}`);
        this.logger.log(`   lang       = ${lang}`);
        this.logger.log('========================================');

        // 1. Récupérer la commande AVEC TOUTES les relations
        this.logger.log(`🔍 [1/6] Recherche de la commande ${orderId}...`);
        const order = await this.orderRepo
            .createQueryBuilder('order')
            .leftJoinAndSelect('order.user', 'user')
            .leftJoinAndSelect('order.addressUser', 'addressUser')
            .leftJoinAndSelect('addressUser.country', 'addressCountry')
            .leftJoinAndSelect('addressUser.city', 'addressCity')
            .leftJoinAndSelect('order.orderItems', 'orderItem')
            .leftJoinAndSelect('orderItem.product', 'product')
            .leftJoinAndSelect('product.company', 'productCompany')
            .leftJoinAndSelect('product.category', 'productCategory')
            .leftJoinAndSelect('product.measure', 'productMeasure')
            .leftJoinAndSelect('order.subOrders', 'subOrder')
            .leftJoinAndSelect('subOrder.items', 'subOrderItem')
            .leftJoinAndSelect('subOrderItem.product', 'subOrderProduct')
            .leftJoinAndSelect('subOrderProduct.company', 'subOrderProductCompany')
            .leftJoinAndSelect('subOrderProduct.category', 'subOrderProductCategory')
            .leftJoinAndSelect('subOrderProduct.measure', 'subOrderProductMeasure')
            .leftJoinAndSelect('subOrder.company', 'subOrderCompany')
            .leftJoinAndSelect('subOrderCompany.city', 'subOrderCompanyCity')
            .where('order.id = :orderId', { orderId })
            .getOne();

        if (!order) {
            this.logger.warn(`❌ Commande ${orderId} introuvable`);
            throw new NotFoundException(
                await this.i18n.translate('order_not_found', lang),
            );
        }

        this.logger.log(`✅ Commande trouvée : ${order.id}`);
        this.logger.log(`   status        = ${order.status}`);
        this.logger.log(`   invoiceNumber = ${order.invoiceNumber}`);
        this.logger.log(`   addressUser   = ${order.addressUser?.id || 'AUCUNE'}`);

        // ✅ Vérifier que l'adresse a des coordonnées GPS
        if (
            !order.addressUser ||
            order.addressUser.latitude == null ||
            order.addressUser.longitude == null
        ) {
            this.logger.warn(`❌ Adresse sans coordonnées GPS`);
            throw new BadRequestException(
                await this.i18n.translate('delivery_address_missing_coordinates', lang),
            );
        }

        this.logger.log(`🎯 Adresse de livraison :`);
        this.logger.log(`   address = ${order.addressUser.address}`);
        this.logger.log(`   lat     = ${order.addressUser.latitude}`);
        this.logger.log(`   lng     = ${order.addressUser.longitude}`);
        this.logger.log(`   phone   = ${order.addressUser.phone}`);
        this.logger.log(`   city    = ${order.addressUser.city?.name ?? 'N/A'}`);
        this.logger.log(`   country = ${order.addressUser.country?.name ?? 'N/A'}`);

        // 3. Vérifier le livreur
        this.logger.log(`🔍 [3/6] Recherche du livreur ${deliverId}...`);
        const deliver = await this.userRepo.findOne({ where: { id: deliverId } });

        if (!deliver) {
            this.logger.warn(`❌ Livreur ${deliverId} introuvable`);
            throw new NotFoundException(
                await this.i18n.translate('user_not_found', lang),
            );
        }

        this.logger.log(`✅ Livreur trouvé : ${deliver.fullName}`);
        this.logger.log(`   role  = ${deliver.role}`);
        this.logger.log(`   phone = ${deliver.phone}`);

        // ✅ Pas seulement les livreurs : tout collaborateur ACTIF qui a la permission sur ce type de commande
        //    dans une branche de la ville de la commande (ou un livreur de la ville, comme avant)
        if ((deliver as any).isActive === false || !(await this.branchDelivery.canBeAssigned(deliverId, order))) {
            this.logger.warn(`❌ ${deliver.fullName} n'a ni la permission sur une branche de la ville, ni le rôle DELIVER`);
            throw new BadRequestException(
                await this.i18n.translate('delivery_branch.user_not_assignable', lang, { name: deliver.fullName ?? '' }),
            );
        }
        this.logger.log(`✅ Personne autorisée à livrer cette commande (rôle ${deliver.role})`);

        // ✅ Commande restaurant : le livreur doit appartenir à la BRANCHE de la commande avec une permission
        //    de traitement (DELIVERY_ENFORCE_BRANCH=false pour désactiver ce contrôle)
        if (
            String(process.env.DELIVERY_ENFORCE_BRANCH ?? 'true').toLowerCase() !== 'false' &&
            this.branchDelivery.isBranchOrder(order) &&
            !(await this.branchDelivery.canProcess(deliverId, orderId))
        ) {
            throw new BadRequestException(
                await this.i18n.translate('delivery_branch.deliverer_not_in_branch', lang),
            );
        }

        // ✅ Toutes les commandes : le livreur doit être rattaché à une branche de la VILLE de la commande
        //    (une commande de Goma ne part pas chez un livreur de Beni ou de Bunia).
        //    Ville inconnue : pas de restriction. DELIVERY_ENFORCE_CITY=false pour désactiver.
        if (this.branchDelivery.enforceCity) {
            const cities = await this.branchDelivery.orderCities(orderId);
            if (cities.length && !(await this.branchDelivery.isDelivererInCities(deliverId, cities.map((c) => c.id)))) {
                throw new BadRequestException(
                    await this.i18n.translate('delivery_branch.deliverer_wrong_city', lang, {
                        city: cities.map((c) => c.name).filter(Boolean).join(', '),
                    }),
                );
            }
        }

        // 4. 🔥 Chercher une affectation active existante
        this.logger.log(`🔍 [4/6] Vérification d'une affectation active...`);
        const existing = await this.assignmentRepo.findOne({
            where: {
                orderId,
                isActive: true,
                status: In([
                    AssignmentStatus.ASSIGNED,
                    AssignmentStatus.PICKED_UP,
                    AssignmentStatus.IN_TRANSIT,
                ]),
            },
        });

        if (existing) {
            // 🔥 Si c'est le même livreur → ne rien changer
            if (existing.deliverId === deliverId) {
                this.logger.log(`ℹ️ Le livreur est déjà affecté à cette commande`);
                return {
                    message: await this.i18n.translate('delivery_assigned', lang),
                    data: existing,
                };
            }

            // 🔥 Sinon → désactiver l'ancienne affectation
            this.logger.log(
                `🔄 Remplacement du livreur : ${existing.deliverId} → ${deliverId}`,
            );
            existing.isActive = false;
            existing.notes = `Remplacé par le livreur ${deliverId}`;
            await this.assignmentRepo.save(existing);
            this.logger.log(`✅ Ancienne affectation désactivée`);

            // ✅ CORRECTION : retirer l'ancien livreur de la room
            this.notificationsGateway.leaveOrderRoom(existing.deliverId, orderId);
            this.logger.log(`🚪 Ancien livreur ${existing.deliverId} retiré de la room order-${orderId}`);
        } else {
            this.logger.log(`✅ Aucune affectation active existante`);
        }

        // 5. Créer la nouvelle affectation
        this.logger.log(`🔍 [5/6] Création de la nouvelle affectation...`);
        const assignment = this.assignmentRepo.create({
            orderId,
            deliverId,
            assignedById,
            status: AssignmentStatus.ASSIGNED,
            assignedAt: new Date(),
            isActive: true,
        });

        const saved = await this.assignmentRepo.save(assignment);

        this.logger.log(`✅ Nouvelle affectation créée :`);
        this.logger.log(`   id         = ${saved.id}`);
        this.logger.log(`   status     = ${saved.status}`);
        this.logger.log(`   assignedAt = ${saved.assignedAt}`);
        this.logger.log(`   assignedBy = ${saved.assignedById}`);

        // 6. Mettre à jour la commande
        this.logger.log(`🔍 [6/6] Mise à jour de la commande...`);
        await this.orderRepo.update(orderId, {
            currentDeliveryUserId: deliverId,
        });
        this.logger.log(
            `✅ Commande mise à jour : currentDeliveryUserId = ${deliverId}`,
        );

        // ============================================================
        // 🔥 7. NOTIFICATIONS (client + livreur + propriétaire)
        // ============================================================
        this.logger.log(`📨 [processOrderNotifications] Début...`);

        try {
            // 🔥 Récupérer l'ID du propriétaire depuis la première sous-commande
            // ⚠️ Adaptez le champ selon votre CompanyEntity (ownerId / userId / createdById)
            let ownerId: string | undefined = undefined;
            if (order.subOrders && order.subOrders.length > 0) {
                const firstSubOrder = order.subOrders[0];
                const company = firstSubOrder.company as any;
                if (company) {
                    ownerId =
                        company.ownerId ||
                        company.userId ||
                        company.createdById ||
                        company.owner?.id ||
                        undefined;
                }
            }

            this.logger.log(`   clientId  = ${order.user.id}`);
            this.logger.log(`   deliverId = ${deliverId}`);
            this.logger.log(`   ownerId   = ${ownerId || 'N/A'}`);

            await this.processOrderNotifications(
                order,              // finalOrder
                order.user,         // user (client)
                order,              // order
                lang,               // lang
                deliverId,          // deliverId
                deliver.fullName,   // deliverName
                deliver.phone,      // deliverPhone
                ownerId,            // ownerId
            );

            this.logger.log(`✅ [processOrderNotifications] Terminé avec succès`);
        } catch (err: any) {
            this.logger.warn(
                `⚠️ Erreur processOrderNotifications: ${err.message}`,
            );
        }

        // ✅ CORRECTION : ajouter le livreur à la room AVANT la notification WS
        this.notificationsGateway.joinOrderRoom(deliverId, orderId);
        this.logger.log(`🔌 Livreur ${deliverId} ajouté à la room order-${orderId}`);

        // 8. Notifier le livreur via WebSocket
        this.logger.log(`📡 Envoi de la notification WebSocket au livreur...`);
        this.notificationsGateway.sendNewDeliveryAssignment(deliverId, {
            assignmentId: saved.id,
            orderId: saved.orderId,
            status: saved.status,
            assignedAt: saved.assignedAt,
            createdAt: saved.createdAt,
        });

        // 9. Vérifier si le livreur est connecté
        const activeUsers = this.notificationsGateway.getActiveUsers();
        const isConnected = activeUsers.includes(deliverId);

        this.logger.log(`🔌 Livreur connecté ? ${isConnected}`);
        this.logger.log(`   Utilisateurs actifs : ${JSON.stringify(activeUsers)}`);

        if (!isConnected) {
            this.logger.log(`📨 Livreur non connecté → envoi push FCM...`);
            // ✅ Vrai push FCM (le WebSocket n'atteint pas un livreur hors ligne, et les
            //    apps n'écoutent pas l'événement socket "notification"). Canal driver.
            await this.pushNotificationHelper.sendPush(
                deliverId,
                await this.i18n.translate('new_delivery_assignment_title', lang),
                await this.i18n.translate('new_delivery_assignment_body', lang, {
                    orderId,
                }),
                {
                    action: 'DELIVERY_ASSIGNED',
                    entity: 'ORDER',
                    entityId: String(orderId),
                    orderId: String(orderId),
                    audience: 'deliverer',
                },
            );
            // Conserve l'enregistrement en base + WhatsApp (sans dépendre du WebSocket).
            await this.notificationsService.sendAndSaveNotification(
                deliverId,
                await this.i18n.translate('new_delivery_assignment_title', lang),
                await this.i18n.translate('new_delivery_assignment_body', lang, {
                    orderId,
                }),
                'DELIVERY' as any,
                {
                    action: 'DELIVERY_ASSIGNED',
                    entity: 'ORDER',
                    entityId: String(orderId),
                    orderId: String(orderId),
                },
            );
            this.logger.log(`✅ Push FCM + enregistrement envoyés au livreur`);
        } else {
            this.logger.log(`✅ Notification WebSocket envoyée au livreur`);
        }

        this.logger.log('========================================');
        this.logger.log(`✅ ASSIGN DELIVERY - SUCCÈS`);
        this.logger.log('========================================');

        return {
            message: await this.i18n.translate('delivery_assigned', lang),
            data: saved,
        };
    }
    // ============================================================
    // 📍 METTRE À JOUR LA POSITION DU LIVREUR
    // ============================================================
    // ============================================================
    async updateLocation(
        orderId: string,
        location: {
            latitude: number;
            longitude: number;
            deliverId?: string;   // ✅ AJOUT (optionnel pour ne rien casser)
        },
    ) {
        this.logger.log('========================================');
        this.logger.log(`📍 UPDATE LOCATION - DÉBUT`);
        this.logger.log(`   orderId   = ${orderId}`);
        this.logger.log(`   latitude  = ${location.latitude}`);
        this.logger.log(`   longitude = ${location.longitude}`);
        this.logger.log(`   deliverId = ${location.deliverId}`);   // ✅ AJOUT log
        this.logger.log('========================================');

        // 1. Récupérer l'affectation active
        this.logger.log(`🔍 [1/4] Recherche de l'affectation active...`);
        const assignment = await this.buildAssignmentQuery('assignment')
            .where('assignment.orderId = :orderId', { orderId })
            .andWhere('assignment.isActive = :isActive', { isActive: true })
            .getOne();

        if (!assignment) {
            this.logger.warn(`❌ Aucune affectation active pour la commande ${orderId}`);
            throw new NotFoundException(
                `Aucune affectation active pour la commande ${orderId}`,
            );
        }

        this.logger.log(`✅ Affectation trouvée :`);
        this.logger.log(`   id        = ${assignment.id}`);
        this.logger.log(`   status    = ${assignment.status}`);
        this.logger.log(`   deliverId = ${assignment.deliverId}`);

        // ============================================================
        // ✅ AJOUT : VÉRIFICATION QUE LE LIVREUR EST BIEN CELUI AFFECTÉ
        // ============================================================
        if (location.deliverId && assignment.deliverId !== location.deliverId) {
            this.logger.warn(
                `🚫 [updateLocation] LIVREUR ${location.deliverId} N'EST PAS affecté à ${orderId} ` +
                `(affecté à: ${assignment.deliverId})`,
            );
            throw new ForbiddenException(
                `Le livreur ${location.deliverId} n'est pas affecté à la commande ${orderId}`,
            );
        }

        // 2. Coordonnées cibles
        const targetLatitude = assignment.order.addressUser?.latitude;
        const targetLongitude = assignment.order.addressUser?.longitude;

        this.logger.log(`🎯 Coordonnées cibles :`);
        this.logger.log(`   address         = ${assignment.order.addressUser?.address}`);
        this.logger.log(`   targetLatitude  = ${targetLatitude}`);
        this.logger.log(`   targetLongitude = ${targetLongitude}`);

        if (targetLatitude == null || targetLongitude == null) {
            this.logger.warn(`❌ Adresse sans coordonnées GPS`);
            throw new BadRequestException(
                `Adresse de livraison sans coordonnées GPS pour la commande ${orderId}`,
            );
        }

        // ============================================================
        // 3. Calculer la direction via Google (fallback Haversine)
        // ============================================================
        this.logger.log(`📐 [2/4] Calcul de la direction (Google Directions)...`);

        let distanceKm: number;
        let estimatedArrivalMinutes: number;
        let polyline: string | null = null;
        let steps: any[] = [];

        try {
            const origin = `${location.latitude},${location.longitude}`;
            const destination = `${targetLatitude},${targetLongitude}`;

            const googleData = await this.googleService.getDirections(
                origin,
                destination,
                false,
                {
                    mode: 'driving',
                    language: 'fr',
                    units: 'metric',
                },
            );

            const route = googleData?.routes?.[0];
            const leg = route?.legs?.[0];

            if (leg && route) {
                distanceKm = Math.round((leg.distance.value / 1000) * 100) / 100;
                estimatedArrivalMinutes = Math.round(leg.duration.value / 60);
                polyline = route.overview_polyline?.points || null;

                steps = (leg.steps || []).map((step: any) => ({
                    distance: step.distance?.text,
                    duration: step.duration?.text,
                    instruction: step.html_instructions
                        ? step.html_instructions.replace(/<[^>]*>/g, '')
                        : null,
                    startLocation: step.start_location,
                    endLocation: step.end_location,
                }));

                this.logger.log(`✅ Google Directions → ${distanceKm} km / ${estimatedArrivalMinutes} min`);
                this.logger.log(`   Polyline: ${polyline ? 'présent' : 'absent'}`);
                this.logger.log(`   Steps: ${steps.length}`);
            } else {
                throw new Error(`Google Directions: aucune route trouvée`);
            }
        } catch (error: any) {
            this.logger.warn(`⚠️ Google Directions échoué (${error.message}) → fallback Haversine`);
            distanceKm = this.calculateDistance(
                location.latitude,
                location.longitude,
                targetLatitude,
                targetLongitude,
            );
            estimatedArrivalMinutes = Math.round((distanceKm / 30) * 60);
            polyline = null;
            steps = [];
            this.logger.log(`✅ Haversine → ${distanceKm} km / ${estimatedArrivalMinutes} min`);
        }

        // 4. Mise à jour de la position
        this.logger.log(`📝 [3/4] Mise à jour de la position...`);
        assignment.currentLatitude = location.latitude;
        assignment.currentLongitude = location.longitude;
        assignment.distanceRemainingKm = distanceKm;
        assignment.estimatedArrivalMinutes = estimatedArrivalMinutes;
        assignment.lastLocationUpdate = new Date();

        const updated = await this.assignmentRepo.save(assignment);
        this.logger.log(`✅ Affectation sauvegardée`);

        // ============================================================
        // 5. Diffuser la position AVEC la direction
        // ============================================================
        this.logger.log(`📡 [4/4] Diffusion WebSocket à la room order-${orderId}...`);
        this.notificationsGateway.sendDeliveryLocation(orderId, {
            orderId,
            deliverId: updated.deliverId,
            latitude: location.latitude,
            longitude: location.longitude,
            distanceRemainingKm: updated.distanceRemainingKm,
            estimatedArrivalMinutes: updated.estimatedArrivalMinutes,
            status: updated.status as string,
            direction: {
                origin: {
                    latitude: location.latitude,
                    longitude: location.longitude,
                },
                polyline,
                steps,
                destination: {
                    latitude: targetLatitude,
                    longitude: targetLongitude,
                },
            },
        });
        this.logger.log(`✅ Diffusé (avec direction)`);

        this.logger.log('========================================');
        this.logger.log(`✅ UPDATE LOCATION - SUCCÈS`);
        this.logger.log('========================================');

        return updated;
    }
    // ============================================================
    // ✅ CHANGER LE STATUT MANUELLEMENT (PAR PIN)
    // ============================================================
    async updateStatus(
        orderId: string,
        pin: string,
        note?: string,
    ) {
        this.logger.log('========================================');
        this.logger.log(`✅ UPDATE STATUS - DÉBUT`);
        this.logger.log(`   orderId = ${orderId}`);
        this.logger.log(`   pin     = ${pin ? '******' : 'N/A'}`);
        this.logger.log(`   note    = ${note ?? 'N/A'}`);
        this.logger.log('========================================');

        const assignment = await this.assignmentRepo
            .createQueryBuilder('assignment')
            .leftJoinAndSelect('assignment.order', 'order')
            .where('assignment.orderId = :orderId', { orderId })
            .andWhere('assignment.isActive = :isActive', { isActive: true })
            .getOne();

        if (!assignment) {
            this.logger.warn(`❌ Affectation introuvable pour ${orderId}`);
            throw new NotFoundException(`Affectation introuvable pour ${orderId}`);
        }

        this.logger.log(
            `✅ Affectation trouvée (status actuel: ${assignment.status})`,
        );

        if (!pin) {
            this.logger.warn(`❌ PIN manquant`);
            throw new BadRequestException(
                'Le PIN de la commande est requis.',
            );
        }

        if (!assignment.order?.pin) {
            this.logger.warn(`❌ Aucun PIN défini sur la commande`);
            throw new BadRequestException(
                'Aucun PIN défini pour cette commande.',
            );
        }

        if (assignment.order.pin !== pin) {
            this.logger.warn(`❌ PIN incorrect pour ${orderId}`);
            throw new BadRequestException(
                'PIN incorrect. La livraison ne peut pas être confirmée.',
            );
        }

        this.logger.log(`✅ PIN correct → passage automatique à DELIVERED`);

        assignment.status = AssignmentStatus.DELIVERED;
        assignment.deliveredAt = new Date();
        assignment.isActive = false;

        if (note) assignment.notes = note;

        await this.orderRepo.update(orderId, {
            status: OrderStatus.DELIVERED,
        });
        this.logger.log(`✅ Order status mis à jour : DELIVERED`);

        const updated = await this.assignmentRepo.save(assignment);
        this.logger.log(
            `✅ Affectation sauvegardée (nouveau status: ${updated.status})`,
        );

        // ============================================================
        // ✅ EXISTANT : diffusion deliveryStatusUpdate
        // ============================================================
        this.logger.log(`📡 Diffusion WebSocket (deliveryStatusUpdate)...`);
        this.notificationsGateway.sendDeliveryStatusUpdate(orderId, {
            orderId,
            status: updated.status as string,
            note: note ?? 'Livraison confirmée par PIN',
        });
        this.logger.log(`✅ deliveryStatusUpdate diffusé`);

        // ============================================================
        // ✅ NOUVEAU : diffusion order-joined (commande complète)
        //    Pour que le front hydrate l'ordre complet à jour.
        // ============================================================
        try {
            const fullOrder = await this.orderRepo.findOne({
                where: { id: orderId },
                relations: [
                    'orderItems.product.company',
                    'orderItems.product.category',
                    'orderItems.product.measure',
                    'subOrders',
                    'subOrders.items.product.company',
                    'subOrders.items.product.category',
                    'subOrders.items.product.measure',
                    'subOrders.company',
                    'user',
                    'addressUser',
                    'deliveryAssignments',
                    'deliveryAssignments.deliver',
                    'deliveryAssignments.assignedBy',
                ],
            });

            await this.notificationsGateway.sendOrderJoinedToRoom(orderId, {
                orderId,
                order: fullOrder,
            });
            this.logger.log(`✅ order-joined diffusé à la room order-${orderId}`);
        } catch (err: any) {
            this.logger.error(
                `⚠️ [updateStatus] sendOrderJoinedToRoom échoué: ${err.message}`,
            );
            // On ne throw pas → ne casse pas le retour de la méthode
        }

        // ============================================================
        // ✅ EXISTANT : retirer le livreur de la room après livraison
        // ============================================================
        // this.notificationsGateway.leaveOrderRoom(updated.deliverId, orderId);
        // this.logger.log(`🚪 Livreur ${updated.deliverId} retiré de la room order-${orderId}`);

        this.logger.log('========================================');
        this.logger.log(`✅ UPDATE STATUS - SUCCÈS`);
        this.logger.log('========================================');

        return updated;
    }
    // ============================================================
    // 1️⃣ CONNECTER LE LIVREUR À LA ROOM
    // ============================================================
    async connectToOrderRoom(
        orderId: string,
        deliverId: string,
        lang: string = 'fr',
    ) {
        this.logger.log('========================================');
        this.logger.log(`🔌 CONNECT TO ORDER ROOM - DÉBUT`);
        this.logger.log(`   orderId   = ${orderId}`);
        this.logger.log(`   deliverId = ${deliverId}`);
        this.logger.log('========================================');

        // Vérifier que l'affectation existe
        const assignment = await this.buildAssignmentQuery('assignment')
            .where('assignment.orderId = :orderId', { orderId })
            .andWhere('assignment.deliverId = :deliverId', { deliverId })
            .andWhere('assignment.isActive = :isActive', { isActive: true })
            .getOne();

        if (!assignment) {
            this.logger.warn(`❌ Aucune affectation active`);
            throw new NotFoundException(
                `Aucune affectation active pour cette commande avec ce livreur`,
            );
        }

        // Connecter à la room
        this.notificationsGateway.joinOrderRoom(deliverId, orderId);

        this.logger.log(`✅ Livreur connecté à la room order-${orderId}`);

        return {
            status: 'connected',
            message: 'Connecté à la room de la commande',
            data: {
                orderId,
                deliverId,
                assignmentId: assignment.id,
                roomName: `order-${orderId}`,
            },
        };
    }

    /**
 * 🔐 Récupérer uniquement les IDs nécessaires pour vérifier l'accès à une commande
 */
    async getOrderAccessInfo(orderId: string): Promise<{
        clientId: string;
        deliverId: string | null;
        assignedById: string | null;
    } | null> {
        this.logger.log(`🔐 [getOrderAccessInfo] orderId = ${orderId}`);

        const order = await this.orderRepo.findOne({
            where: { id: orderId },
            select: ['id', 'userId'],
        });

        if (!order) {
            this.logger.warn(`❌ Commande introuvable: ${orderId}`);
            return null;
        }

        const assignment = await this.assignmentRepo.findOne({
            where: {
                orderId,
                isActive: true,
            },
            select: ['id', 'deliverId', 'assignedById'],
        });

        return {
            clientId: order.userId,
            deliverId: assignment?.deliverId || null,
            assignedById: assignment?.assignedById || null,
        };
    }

    // ============================================================
    // 2️⃣ DÉMARRER / ARRÊTER LE TRACKING
    // ============================================================
    async toggleTracking(
        orderId: string,
        deliverId: string,
        action: 'start' | 'stop',
        lang: string = 'fr',
    ) {
        this.logger.log('========================================');
        this.logger.log(`🚚 TOGGLE TRACKING - DÉBUT`);
        this.logger.log(`   orderId   = ${orderId}`);
        this.logger.log(`   deliverId = ${deliverId}`);
        this.logger.log(`   action    = ${action}`);
        this.logger.log('========================================');

        const assignment = await this.buildAssignmentQuery('assignment')
            .where('assignment.orderId = :orderId', { orderId })
            .andWhere('assignment.deliverId = :deliverId', { deliverId })
            .andWhere('assignment.isActive = :isActive', { isActive: true })
            .getOne();

        if (!assignment) {
            this.logger.warn(`❌ Aucune affectation active`);
            throw new NotFoundException(
                `Aucune affectation active pour cette commande avec ce livreur`,
            );
        }

        // ============================================================
        // ACTION: START
        // ============================================================
        if (action === 'start') {
            const allowedStatuses = [
                AssignmentStatus.ASSIGNED,
                AssignmentStatus.PICKED_UP,
            ];

            if (!allowedStatuses.includes(assignment.status)) {
                throw new BadRequestException(
                    `Impossible de démarrer le tracking. Statut actuel : ${assignment.status}`,
                );
            }

            if (assignment.status === AssignmentStatus.ASSIGNED) {
                assignment.status = AssignmentStatus.PICKED_UP;
                assignment.pickedUpAt = new Date();
            }

            assignment.lastLocationUpdate = new Date();
            const updated = await this.assignmentRepo.save(assignment);

            this.notificationsGateway.sendDeliveryStatusUpdate(orderId, {
                orderId,
                status: updated.status as string,
                note: 'Tracking démarré',
            });

            this.logger.log(`✅ Tracking démarré`);

            return {
                status: 'started',
                message: 'Tracking démarré avec succès',
                data: {
                    assignmentId: updated.id,
                    orderId: updated.orderId,
                    status: updated.status,
                    action: 'start',
                    startedAt: updated.lastLocationUpdate,
                },
            };
        }

        // ============================================================
        // ACTION: STOP
        // ============================================================
        if (action === 'stop') {
            this.notificationsGateway.sendDeliveryStatusUpdate(orderId, {
                orderId,
                status: assignment.status as string,
                note: 'Tracking arrêté',
            });

            this.logger.log(`✅ Tracking arrêté`);

            return {
                status: 'stopped',
                message: 'Tracking arrêté avec succès',
                data: {
                    assignmentId: assignment.id,
                    orderId: assignment.orderId,
                    status: assignment.status,
                    action: 'stop',
                    stoppedAt: new Date(),
                },
            };
        }

        throw new BadRequestException(
            `Action non reconnue : ${action}. Utilisez 'start' ou 'stop'.`,
        );
    }

    // ============================================================
    // 3️⃣ ENVOYER UNE POSITION
    // ============================================================
    async sendPosition(
        orderId: string,
        deliverId: string,
        location: { latitude: number; longitude: number },
        lang: string = 'fr',
    ) {
        this.logger.log('========================================');
        this.logger.log(`📍 SEND POSITION - DÉBUT`);
        this.logger.log(`   orderId   = ${orderId}`);
        this.logger.log(`   deliverId = ${deliverId}`);
        this.logger.log(`   lat/lng   = ${location.latitude}, ${location.longitude}`);
        this.logger.log('========================================');

        const assignment = await this.buildAssignmentQuery('assignment')
            .where('assignment.orderId = :orderId', { orderId })
            .andWhere('assignment.deliverId = :deliverId', { deliverId })
            .andWhere('assignment.isActive = :isActive', { isActive: true })
            .getOne();

        if (!assignment) {
            throw new NotFoundException(
                `Aucune affectation active pour cette commande avec ce livreur`,
            );
        }

        const targetLatitude = assignment.order.addressUser?.latitude;
        const targetLongitude = assignment.order.addressUser?.longitude;

        if (targetLatitude == null || targetLongitude == null) {
            throw new BadRequestException(
                `Adresse de livraison sans coordonnées GPS`,
            );
        }

        // Calculer la distance + direction via Google (fallback Haversine)
        let distanceKm: number;
        let estimatedArrivalMinutes: number;
        let polyline: string | null = null;
        let steps: any[] = [];

        try {
            const origin = `${location.latitude},${location.longitude}`;
            const destination = `${targetLatitude},${targetLongitude}`;

            const googleData = await this.googleService.getDirections(
                origin,
                destination,
                false,
                { mode: 'driving', language: 'fr', units: 'metric' },
            );

            const route = googleData?.routes?.[0];
            const leg = route?.legs?.[0];

            if (leg && route) {
                distanceKm = Math.round((leg.distance.value / 1000) * 100) / 100;
                estimatedArrivalMinutes = Math.round(leg.duration.value / 60);
                polyline = route.overview_polyline?.points || null;

                steps = (leg.steps || []).map((step: any) => ({
                    distance: step.distance?.text,
                    duration: step.duration?.text,
                    instruction: step.html_instructions
                        ? step.html_instructions.replace(/<[^>]*>/g, '')
                        : null,
                    startLocation: step.start_location,
                    endLocation: step.end_location,
                }));

                this.logger.log(`✅ Google → ${distanceKm} km / ${estimatedArrivalMinutes} min`);
            } else {
                throw new Error(`Google: aucune route trouvée`);
            }
        } catch (error: any) {
            this.logger.warn(`⚠️ Google échoué (${error.message}) → fallback Haversine`);
            distanceKm = this.calculateDistance(
                location.latitude,
                location.longitude,
                targetLatitude,
                targetLongitude,
            );
            estimatedArrivalMinutes = Math.round((distanceKm / 30) * 60);
            polyline = null;
            steps = [];
        }

        // Mettre à jour la position
        assignment.currentLatitude = location.latitude;
        assignment.currentLongitude = location.longitude;
        assignment.distanceRemainingKm = distanceKm;
        assignment.estimatedArrivalMinutes = estimatedArrivalMinutes;
        assignment.lastLocationUpdate = new Date();

        const updated = await this.assignmentRepo.save(assignment);

        // Diffuser via WebSocket
        this.notificationsGateway.sendDeliveryLocation(orderId, {
            orderId,
            deliverId: updated.deliverId,
            latitude: location.latitude,
            longitude: location.longitude,
            distanceRemainingKm: updated.distanceRemainingKm,
            estimatedArrivalMinutes: updated.estimatedArrivalMinutes,
            status: updated.status as string,
            direction: {
                origin: {                              // ⬅️ AJOUT
                    latitude: location.latitude,
                    longitude: location.longitude,
                },
                polyline,
                steps,
                destination: {
                    latitude: targetLatitude,
                    longitude: targetLongitude,
                },
            },
        });

        this.logger.log(`✅ Position diffusée`);

        return {
            status: 'position_received',
            message: 'Position enregistrée et diffusée',
            data: {
                orderId,
                deliverId: updated.deliverId,
                latitude: location.latitude,
                longitude: location.longitude,
                distanceRemainingKm: updated.distanceRemainingKm,
                estimatedArrivalMinutes: updated.estimatedArrivalMinutes,
                status: updated.status,
                updatedAt: updated.lastLocationUpdate,
            },
        };
    }

    // ============================================================
    // 🚚 LISTE DES AFFECTATIONS ACTIVES DU LIVREUR
    // ============================================================
    // ============================================================
    async getDeliverAssignments(userId: string, filterOrderId?: string) {
        this.logger.log(
            `📋 GET DELIVER ASSIGNMENTS - userId = ${userId}, filterOrderId = ${filterOrderId || 'N/A'}`,
        );

        // 🔍 Récupérer le user pour connaître son rôle
        const user = await this.userRepo.findOne({
            where: { id: userId },
        });

        if (!user) {
            throw new NotFoundException(
                await this.i18n.translate('user_not_found', 'fr'),
            );
        }

        this.logger.log(`👤 User role = ${user.role}`);

        const query = this.buildAssignmentQuery('assignment');

        // 🔐 Filtre dynamique selon le rôle
        if (user.role === UserRole.CUSTOMER || user.role === UserRole.DRIVER) {
            // ✅ Ses commandes (client) + les commandes qu'on lui a confiées à livrer (collaborateur avec permission)
            query.andWhere('(order.userId = :userId OR assignment.deliverId = :userId)', { userId });
            this.logger.log(`👤 Client / collaborateur → order.userId = ${userId} ou deliverId = ${userId}`);
        } else if (user.role === UserRole.DELIVER) {
            query.andWhere('assignment.deliverId = :userId', { userId });
            this.logger.log(`🚚 Livreur → deliverId = ${userId}`);
        } else if (
            user.role === UserRole.SUPER_ADMIN ||
            user.role === UserRole.ADMIN
        ) {
            this.logger.log(`🔓 Admin → accès total`);
        } else {
            this.logger.warn(`⚠️ Rôle non supporté : ${user.role}`);
            return {
                message: 'Aucune commande disponible pour ce rôle',
                data: [],
            };
        }

        // ============================================================
        // ✅ AJOUT : filtre optionnel sur orderId
        // ============================================================
        if (filterOrderId) {
            query.andWhere('assignment.orderId = :filterOrderId', { filterOrderId });
            this.logger.log(`🎯 Filtre sur orderId = ${filterOrderId}`);
        }

        const assignments = await query
            .andWhere('assignment.isActive = :isActive', { isActive: true })
            .orderBy('assignment.createdAt', 'DESC')
            .getMany();

        this.logger.log(`✅ ${assignments.length} commande(s) trouvée(s)`);

        // 🔥 Trackings actifs en mémoire
        const activeOrderIds = this.notificationsGateway.getActiveTrackings(userId);

        // 🔥 RETOURNER UN TABLEAU DE COMMANDES
        return {
            message: 'Commandes récupérées avec succès',
            data: assignments.map((a) => ({
                // ============================================================
                // 📦 INFOS COMPLÈTES DE LA COMMANDE
                // ============================================================
                id: a.order?.id,
                invoiceNumber: a.order?.invoiceNumber,
                status: a.order?.status,
                paymentStatus: a.order?.paymentStatus,
                paid: a.order?.paid,
                // ✅ Le PIN n'est jamais montré à un collaborateur qui livre la commande d'un autre client
                //    (rôle DELIVER : inchangé)
                pin:
                    a.order?.userId === userId ||
                    [UserRole.DELIVER, UserRole.ADMIN, UserRole.SUPER_ADMIN].includes(user.role as UserRole)
                        ? a.order?.pin
                        : undefined,
                // ✅ true = commande que cette personne doit livrer (et non sa propre commande)
                asDeliverer: a.deliverId === userId,
                readyToPay: a.order?.readyToPay,

                // 💰 Montants
                totalAmount: a.order?.totalAmount,
                grandTotal: a.order?.grandTotal,
                shippingCost: a.order?.shippingCost,
                currency: a.order?.currency,

                // 💳 Paiement
                paymentMethod: a.order?.paymentMethod,
                appliedFeeRate: a.order?.appliedFeeRate,
                transactionFee: a.order?.transactionFee,

                // 🏢 Type de commande
                type: a.order?.type,
                shopType: a.order?.shopType,
                whatsapp_number: a.order?.whatsapp_number,

                // 🕐 Dates
                createdAt: a.order?.createdAt,
                updatedAt: a.order?.updatedAt,
                validatedAt: a.order?.validatedAt,
                processingAt: a.order?.processingAt,
                completedAt: a.order?.completedAt,
                deliveredAt: a.order?.deliveredAt,
                rejectedAt: a.order?.rejectedAt,
                cancelledAt: a.order?.cancelledAt,
                cancellationReason: a.order?.cancellationReason,

                // 👤 Client
                user: a.order?.user
                    ? {
                        id: a.order.user.id,
                        fullName: a.order.user.fullName,
                        phone: a.order.user.phone,
                        email: a.order.user.email,
                        image: a.order.user.image,
                    }
                    : null,

                // 📍 Adresse
                addressUser: a.order?.addressUser
                    ? {
                        id: a.order.addressUser.id,
                        address: a.order.addressUser.address,
                        firstName: a.order.addressUser.firstName,
                        lastName: a.order.addressUser.lastName,
                        phone: a.order.addressUser.phone,
                        latitude: a.order.addressUser.latitude,
                        longitude: a.order.addressUser.longitude,
                        city: a.order.addressUser.city,
                        country: a.order.addressUser.country,
                    }
                    : null,

                // 📦 Items & sous-commandes
                orderItems: a.order?.orderItems,
                subOrders: a.order?.subOrders,

                // 🚚 Livreur affecté (courant)
                currentDeliveryUser: a.order?.currentDeliveryUser
                    ? {
                        id: a.order.currentDeliveryUser.id,
                        fullName: a.order.currentDeliveryUser.fullName,
                        phone: a.order.currentDeliveryUser.phone,
                        image: a.order.currentDeliveryUser.image,
                    }
                    : null,

                // 👤 Validé par
                validatedBy: a.order?.validatedBy
                    ? {
                        id: a.order.validatedBy.id,
                        fullName: a.order.validatedBy.fullName,
                    }
                    : null,

                // 👤 Traité par
                processingBy: a.order?.processingBy
                    ? {
                        id: a.order.processingBy.id,
                        fullName: a.order.processingBy.fullName,
                    }
                    : null,

                // 👤 Complété par
                completedBy: a.order?.completedBy
                    ? {
                        id: a.order.completedBy.id,
                        fullName: a.order.completedBy.fullName,
                    }
                    : null,

                // 👤 Livré par
                deliveredBy: a.order?.deliveredBy
                    ? {
                        id: a.order.deliveredBy.id,
                        fullName: a.order.deliveredBy.fullName,
                    }
                    : null,

                // 👤 Rejeté par
                rejectedBy: a.order?.rejectedBy
                    ? {
                        id: a.order.rejectedBy.id,
                        fullName: a.order.rejectedBy.fullName,
                    }
                    : null,

                // ============================================================
                // 🚚 INFOS AFFECTATION
                // ============================================================
                deliver: a.deliver
                    ? {
                        id: a.deliver.id,
                        fullName: a.deliver.fullName,
                        phone: a.deliver.phone,
                        image: a.deliver.image,
                    }
                    : null,

                assignedBy: a.assignedBy
                    ? {
                        id: a.assignedBy.id,
                        fullName: a.assignedBy.fullName,
                        role: a.assignedBy.role,
                    }
                    : null,

                assignment: {
                    assignmentId: a.id,
                    status: a.status,
                    assignedAt: a.assignedAt,
                    pickedUpAt: a.pickedUpAt,
                    deliveredAt: a.deliveredAt,
                    isActive: a.isActive,
                },

                // ============================================================
                // 📍 TRACKING
                // ============================================================
                tracking: {
                    isActive: activeOrderIds.includes(a.orderId),
                    currentLatitude: a.currentLatitude,
                    currentLongitude: a.currentLongitude,
                    distanceRemainingKm: a.distanceRemainingKm,
                    estimatedArrivalMinutes: a.estimatedArrivalMinutes,
                    lastLocationUpdate: a.lastLocationUpdate,
                },
            })),
        };
    }
    // ============================================================
    // 📍 DERNIÈRE POSITION
    // ============================================================
    async getLastLocation(orderId: string) {
        this.logger.log(`📍 GET LAST LOCATION - orderId = ${orderId}`);

        const assignment = await this.buildAssignmentQuery('assignment')
            .where('assignment.orderId = :orderId', { orderId })
            .andWhere('assignment.isActive = :isActive', { isActive: true })
            .getOne();

        if (!assignment) {
            this.logger.warn(`❌ Aucune affectation active pour ${orderId}`);
            return {
                orderId,
                status: null,
                message: 'Aucune affectation active',
            };
        }

        this.logger.log(`✅ Affectation trouvée`);
        this.logger.log(`   status    = ${assignment.status}`);
        this.logger.log(`   deliverId = ${assignment.deliverId}`);
        this.logger.log(
            `   lat/lng   = ${assignment.currentLatitude}, ${assignment.currentLongitude}`,
        );

        return {
            orderId,

            deliverId: assignment.deliverId,
            deliverName: assignment.deliver?.fullName,
            deliverPhone: assignment.deliver?.phone,
            deliverImage: assignment.deliver?.image,
            deliver: assignment.deliver,
            assignedBy: assignment.assignedBy,

            latitude: assignment.currentLatitude,
            longitude: assignment.currentLongitude,
            speed: assignment.currentSpeed,
            heading: assignment.currentHeading,

            targetLatitude: assignment.order?.addressUser?.latitude,
            targetLongitude: assignment.order?.addressUser?.longitude,
            deliveryAddress: assignment.order?.addressUser
                ? {
                    address: assignment.order.addressUser.address,
                    firstName: assignment.order.addressUser.firstName,
                    lastName: assignment.order.addressUser.lastName,
                    phone: assignment.order.addressUser.phone,
                    city: assignment.order.addressUser.city,
                    country: assignment.order.addressUser.country,
                }
                : null,

            order: assignment.order,

            distanceRemainingKm: assignment.distanceRemainingKm,
            estimatedArrivalMinutes: assignment.estimatedArrivalMinutes,
            status: assignment.status,
            lastLocationUpdate: assignment.lastLocationUpdate,
            assignedAt: assignment.assignedAt,
            pickedUpAt: assignment.pickedUpAt,
            deliveredAt: assignment.deliveredAt,
        };
    }

    // ============================================================
    // 📐 CALCUL DE DISTANCE (Haversine)
    // ============================================================
    private calculateDistance(
        lat1: number,
        lon1: number,
        lat2: number,
        lon2: number,
    ): number {
        const R = 6371;
        const dLat = this.toRad(lat2 - lat1);
        const dLon = this.toRad(lon2 - lon1);

        const a =
            Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(this.toRad(lat1)) *
            Math.cos(this.toRad(lat2)) *
            Math.sin(dLon / 2) *
            Math.sin(dLon / 2);

        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return Math.round(R * c * 100) / 100;
    }

    private toRad(deg: number): number {
        return deg * (Math.PI / 180);
    }
}
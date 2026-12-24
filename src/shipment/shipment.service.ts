import { BranchStockService } from 'src/branch-stock/branch-stock.service';
import { NotificationIntelligenceService } from 'src/notification/notification-intelligence.service';
﻿/* eslint-disable @typescript-eslint/no-unused-vars */
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository, In } from 'typeorm';
import { CreateShipmentDto } from './dto/create-shipment.dto';
import { UpdateShipmentDto } from './dto/update-shipment.dto';
import { TypeTransport } from './entity/type-transport.entity';
import { PackageDetails } from './entity/package-details.entity';
import { Shipment } from './entity/shipment.entity';
import { ShipmentStatus } from './enum/shipment.dto';
import { TrackingNumberUtil } from 'src/users/utility/helpers/tracking-number.util';
import { UserEntity } from 'src/users/entities/user.entity';
import { ShipmentPriceDto } from './dto/createShipmentPrice.dto';
import { SmsHelper } from 'src/users/utility/helpers/sms.helper';
import { MailOrderService } from 'src/email/emailorder.service';
import { CreateShipmentAdminDto } from './dto/create-shipment.admin.dto';
import { UpdateShipmentAdminDto } from './dto/update-shipment.admin.dto';
import { GeneratePin } from 'src/users/utility/helpers/GeneratePin.util';
import { MailService } from 'src/email/email.service';
import { CollectShipmentResponseDto } from './dto/collect-shipment-response.dto';
import { CollectShipmentBodyDto } from './dto/collect-shipment-body.dto';
import { OperationEntity } from 'src/operation/entity/operation.entity';
import { ShipmentPaymentEntity, ShipmentPaymentMethod, ShipmentPaymentStatus } from './entity/shipment-payment.entity';
import { OperationStatus } from 'src/operation/enum/operation.status.enum';
import { PawapayService } from 'src/pawapay/pawapay.service';
import { UserRole } from 'src/users/enum/user-role-enum';
import { CollectShipmentBodyAdminDto } from './dto/collect-shipment-bodyAdmin.dto';
import { PaymentMethod } from 'src/operation/enum/payment-method.enum';
import { OtpEntity } from 'src/otp/entities/otp.entity';
import * as bcrypt from 'bcryptjs';
import { UserPlatformRoleEntity } from 'src/users/entities/user_plateform_roles.entity';
import { NotificationsService } from 'src/notification/notifications.service';
import { NotificationType } from 'src/notification/type/notification.type';
import { FilesService } from 'src/files/files.service';
import { PermissionHelper } from 'src/users/utility/helpers/permission.helper';
import { BranchEntity } from 'src/branch/entity/branch.entity';
import { PushNotificationHelper } from 'src/users/utility/helpers/push-notification.helper';
import { NotificationHelper } from 'src/notification/utils/notification.helper';
import { UserHasCompanyEntity } from 'src/user_has_company/entities/user_has_company.entity';
import { CompanyHasUserResource } from 'src/company_has_usrResource/entities/company_has_userResource.entity';
import { CompanyEntity } from 'src/company/entities/company.entity';
import { I18nService } from 'src/libs/common/src';
import { FpayService } from 'src/fpay/fpay.service';
import { PickupTariffService } from 'src/pickup-tariff/pickup-tariff.service';
import { ShipmentPickupPaymentStatus, ShipmentPickupPaymentTiming } from './enum/shipment-pickup.enum';
import { CollectShipmentPickupPaymentDto } from './dto/pickup-payment.dto';
import { BranchDeliveryService } from 'src/order/branch-delivery.service';
import { LoyaltySourceType, LoyaltyTier, LoyaltyTransactionType, UserLoyaltyEntity } from 'src/users/entities/user-loyalty.entity';
import { CompanySettingsEntity } from 'src/company/entities/company-settings.entity';
import { UserLoyaltyHistoryEntity } from 'src/users/entities/user-loyalty-history.entity';
import { InvoiceConfigurationEntity } from 'src/company/entities/invoice-configuration.entity';
import { SmsService } from 'src/users/utility/sms/sms.service';
import { SmsQuotaService } from 'src/users/utility/sms/sms-quota.service';
import { SmsCategory } from 'src/users/utility/sms/entity/sms-recharge.entity';
import { formatShipmentAmount, resolveShipmentCurrency } from './shipment-currency';
import { WhatsAppService } from 'src/notification/whatsapp/whatsapp.service';
import { resolveInvoiceStatusFilter, withInvoiceInfo } from './invoice-link.util';
import { WhatsAppTemplateService } from 'src/notification/whatsapp/whatsapp-template.service';
import { PaymentAttemptType } from 'src/pawapay/entity/payment-attempt.entity';
import { PawapayService as PawapayServiceStatic } from 'src/pawapay/pawapay.service';

/** ✅ La fidélité n'est jamais conditionnée par un paiement : elle est payée à la création du shipment, pas au ramassage ni à l'encaissement. */
const LOYALTY_ON_PAYMENT = false;

@Injectable()
export class ShipmentService {
  constructor(
    @InjectRepository(Shipment)
    private shipmentRepo: Repository<Shipment>,
    @InjectRepository(PackageDetails)
    private packageRepo: Repository<PackageDetails>,
    @InjectRepository(TypeTransport)
    private transportRepo: Repository<TypeTransport>,
    @InjectRepository(OperationEntity)
    private operation: Repository<OperationEntity>,
    @InjectRepository(UserEntity, 'default')
    private userRepo: Repository<UserEntity>,
    @InjectRepository(OtpEntity)
    private readonly otpRepository: Repository<OtpEntity>,
    private readonly smsHelper: SmsHelper,
    private readonly mailService: MailOrderService,
    private readonly mailServic: MailService,
    private readonly dataSource: DataSource,
    private readonly pawapayService: PawapayService,
    @InjectRepository(UserPlatformRoleEntity)
    private readonly userPlatformRoleRepo: Repository<UserPlatformRoleEntity>,
    private readonly notificationsService: NotificationsService,
    private readonly filesService: FilesService,
    private readonly permissionHelper: PermissionHelper,
    @InjectRepository(BranchEntity)
    private readonly branchRepo: Repository<BranchEntity>,
    private readonly pushNotificationHelper: PushNotificationHelper,
    private readonly notificationHelper: NotificationHelper,
    @InjectRepository(UserHasCompanyEntity)
    private readonly userHasCompanyRepo: Repository<UserHasCompanyEntity>,
    @InjectRepository(CompanyHasUserResource)
    private readonly companyHasUserResourceRepo: Repository<CompanyHasUserResource>,

    @InjectRepository(UserLoyaltyEntity)
    private readonly userLoyaltyRepo: Repository<UserLoyaltyEntity>,
    private readonly whatsappService: WhatsAppService, // 📲 module WhatsApp global
    private readonly whatsappTemplates: WhatsAppTemplateService,

    @InjectRepository(CompanySettingsEntity)
    private readonly companySettingsRepo: Repository<CompanySettingsEntity>,

    @InjectRepository(UserLoyaltyHistoryEntity)
    private readonly loyaltyHistoryRepo: Repository<UserLoyaltyHistoryEntity>,

    @InjectRepository(CompanyEntity)
    private readonly companyRepo: Repository<CompanyEntity>,

    private readonly i18n: I18nService,
    private readonly fpayService: FpayService,
    // ✅ Tarifs de ramassage (calcul/validation du prix selon le poids)
    private readonly pickupTariffService: PickupTariffService,
    // ✅ Notification/appel des livreurs de la branche (par ville du ramassage)
    @Inject(forwardRef(() => BranchDeliveryService))
    private readonly branchDeliveryService: BranchDeliveryService,

    @InjectRepository(InvoiceConfigurationEntity)
    private readonly invoiceConfigRepo: Repository<InvoiceConfigurationEntity>,

    private readonly smsService: SmsService,

    private readonly smsQuotaService: SmsQuotaService,

    private readonly branchStockService: BranchStockService, // ✅ stock des branches

    // 🌍 Historique géographique (Phase 3) — best-effort, ne bloque jamais
    private readonly notifIntel: NotificationIntelligenceService,
  ) { }

  // ----------------------------------------------------------------------
  // MÉTHODES PRIVÉES
  // ----------------------------------------------------------------------

  /**
   * ✅ Vérifie le quota SMS SHIPMENT sans jamais bloquer le traitement métier.
   * Retourne true si un SMS peut être envoyé (quota OK),
   * false si le quota est épuisé OU en cas d'erreur technique.
   *
   * ⚠️ IMPORTANT : un retour `false` ne doit PAS faire échouer l'appelant.
   * Il doit juste logger et continuer.
   */
  private async consumeSmsQuota(
    referenceId: string | undefined,
    referenceType: string,
    // ✅ Numéro du destinataire : le quota de SON pays est décompté
    phone?: string | null,
  ): Promise<boolean> {
    try {
      const result = await this.smsQuotaService.tryConsume(SmsCategory.SHIPMENT, 1, phone);
      if (!result.allowed) {
        console.warn(
          `[Shipment] Quota SMS SHIPMENT épuisé (remaining: ${result.quotaBefore}) -> SMS non envoyé [${referenceType}]`,
        );
        return false;
      }
      console.log(
        `[Shipment] Quota décompté (avant: ${result.quotaBefore}, après: ${result.quotaAfter}) [${referenceType}]`,
      );
      return true;
    } catch (error: any) {
      // ⚠️ En cas d'erreur technique, on ne bloque pas non plus.
      console.error(`[Shipment] Erreur quota SMS:`, error.message);
      return false;
    }
  }

  // Remplacer la méthode privée par :
  private async validateShipmentSections(dto: CreateShipmentDto, lang: string): Promise<string[]> {
    const errors: string[] = [];
    const isAnySectionEnabled =
      dto.pickupEnabled || dto.shippingEnabled || dto.deliveryEnabled;
    if (!isAnySectionEnabled) {
      errors.push(await this.i18n.translate('shipment.error.no_section_enabled', lang));
    }
    if (dto.shippingEnabled) {
      const requiredShippingFields = ['shippingFrom', 'shippingTo'] as const;
      for (const field of requiredShippingFields) {
        if (!dto[field] || dto[field].toString().trim() === '') {
          errors.push(await this.i18n.translate('shipment.error.shipping_field_required', lang, { field }));
        }
      }
    }
    if (dto.deliveryEnabled) {
      if (!dto.deliveryAddressId || dto.deliveryAddressId.toString().trim() === '') {
        errors.push(await this.i18n.translate('shipment.error.delivery_address_required', lang));
      }
    }
    return errors;
  }

  private async processShipmentNotifications(
    shipment: Shipment,
    packageEntity: PackageDetails,
    currentUser: UserEntity,
    lang: string,
  ): Promise<void> {
    try {
      const hasEmail = currentUser.email && currentUser.email.trim() !== '';
      const hasPhone = currentUser.phone && currentUser.phone.trim() !== '';

      const companiesToNotify: Array<{
        companyId: string;
        type: 'pickup' | 'shipping' | 'delivery';
        company: CompanyEntity | null | undefined;
      }> = [];

      if (shipment.pickupCompanyId) {
        companiesToNotify.push({
          companyId: shipment.pickupCompanyId,
          type: 'pickup',
          company: shipment.pickupCompany,
        });
      }
      if (shipment.shippingCompanyId) {
        companiesToNotify.push({
          companyId: shipment.shippingCompanyId,
          type: 'shipping',
          company: shipment.shippingCompany,
        });
      }
      if (shipment.deliveryCompanyId) {
        companiesToNotify.push({
          companyId: shipment.deliveryCompanyId,
          type: 'delivery',
          company: shipment.deliveryCompany,
        });
      }

      // ============================================================
      // CHARGER LA CONFIG DE FACTURE
      // Priorité : shippingCompany > pickupCompany > deliveryCompany
      // ============================================================
      let mainCompanyId: string | null = null;
      if (shipment.shippingCompanyId) {
        mainCompanyId = shipment.shippingCompanyId;
      } else if (shipment.pickupCompanyId) {
        mainCompanyId = shipment.pickupCompanyId;
      } else if (shipment.deliveryCompanyId) {
        mainCompanyId = shipment.deliveryCompanyId;
      }

      // LOG 1 : IDs des companies
      console.log('============================================');
      console.log('[Invoice] ETAPE 1 - IDs des companies');
      console.log('============================================');
      console.log('   shipment.pickupCompanyId   :', shipment.pickupCompanyId);
      console.log('   shipment.shippingCompanyId :', shipment.shippingCompanyId);
      console.log('   shipment.deliveryCompanyId :', shipment.deliveryCompanyId);
      console.log('   -> mainCompanyId retenu    :', mainCompanyId);
      console.log('============================================');

      let invoiceConfig: InvoiceConfigurationEntity | null = null;
      if (mainCompanyId) {
        invoiceConfig = await this.invoiceConfigRepo.findOne({
          where: { companyId: mainCompanyId },
        });

        // LOG 2 : Config brute depuis la BDD
        console.log('============================================');
        console.log('[Invoice] ETAPE 2 - Config chargée depuis la BDD');
        console.log('============================================');
        console.log('   trouvée ?  :', !!invoiceConfig);
        if (invoiceConfig) {
          console.log('   id         :', invoiceConfig.id);
          console.log('   companyId  :', invoiceConfig.companyId);
          console.log('   logo       :', invoiceConfig.logo);
          console.log('   email      :', invoiceConfig.email);
          console.log('   phone      :', invoiceConfig.phone);
          console.log('   address    :', invoiceConfig.address);
          console.log('   rccm       :', invoiceConfig.rccm);
          console.log('   website    :', invoiceConfig.website);
        }
        console.log('============================================');
      } else {
        console.log('[Invoice] Aucun mainCompanyId -> pas de config à charger');
      }

      const notificationOptions: any = {
        userId: currentUser.id,
        pushTitle: await this.i18n.translate(
          'shipment.push.created_title',
          lang,
        ),
        pushBody: await this.i18n.translate(
          'shipment.push.created_body',
          lang,
          {
            trackingNumber: shipment.trackingNumber,
          },
        ),
        pushData: {
          entity: 'SHIPMENT',
          entityId: shipment.id,
          shipmentId: shipment.id,
          deepLink: `${process.env.PUSH_DEEPLINK_SCHEME || 'favorhelp'}://shipments/${shipment.id}`,
        },
      };

      // ============================================================
      // EMAIL - Envoi de la facture PDF
      // ============================================================
      if (hasEmail) {
        notificationOptions.emailTo = currentUser.email;
        notificationOptions.emailSubject = await this.i18n.translate(
          'shipment.email.created_subject',
          lang,
        );
        notificationOptions.emailTemplate = 'shipment.ejs';
        notificationOptions.sendShipmentPdf = true;

        // Context COMPLET
        notificationOptions.emailContext = {
          shipment: shipment,
          package: packageEntity,
          lang: lang,
          user: currentUser,
          invoiceConfig: invoiceConfig,

          translations: {
            shipment_title: await this.i18n.translate(
              'shipment.email.confirmation_title',
              lang,
            ),
            shipment: await this.i18n.translate(
              'shipment.email.waybill',
              lang,
            ),
            tracking: await this.i18n.translate(
              'shipment.email.tracking_number',
              lang,
            ),
            date: await this.i18n.translate('shipment.email.date', lang),

            status_pending: await this.i18n.translate(
              'shipment.status.pending',
              lang,
            ),
            status_in_transit: await this.i18n.translate(
              'shipment.status.in_transit',
              lang,
            ),
            status_delivered: await this.i18n.translate(
              'shipment.status.delivered',
              lang,
            ),
            status_cancelled: await this.i18n.translate(
              'shipment.status.cancelled',
              lang,
            ),

            description: await this.i18n.translate(
              'shipment.email.description',
              lang,
            ),
            quantity: await this.i18n.translate(
              'shipment.email.quantity',
              lang,
            ),
            weight: await this.i18n.translate('shipment.email.weight', lang),
            value: await this.i18n.translate('shipment.email.value', lang),
            fragile: await this.i18n.translate(
              'shipment.email.fragile',
              lang,
            ),

            yes: await this.i18n.translate('common.yes', lang),
            no: await this.i18n.translate('common.no', lang),

            pickup: await this.i18n.translate(
              'shipment.email.pickup_service',
              lang,
            ),
            shipping: await this.i18n.translate(
              'shipment.email.shipping_service',
              lang,
            ),
            delivery: await this.i18n.translate(
              'shipment.email.delivery_address',
              lang,
            ),
            from: await this.i18n.translate('shipment.email.from', lang),
            to: await this.i18n.translate('shipment.email.to', lang),
            contact: await this.i18n.translate(
              'shipment.email.contact',
              lang,
            ),
            phone: await this.i18n.translate('shipment.email.phone', lang),
            address: await this.i18n.translate(
              'shipment.email.address',
              lang,
            ),

            notes_conditions: await this.i18n.translate(
              'shipment.email.note_pdf',
              lang,
            ),
            shipment_note_1: await this.i18n.translate(
              'shipment.email.keep_document',
              lang,
            ),
            shipment_note_2: await this.i18n.translate(
              'shipment.email.present_on_pickup',
              lang,
            ),
            thank_you_footer: await this.i18n.translate(
              'shipment.email.thank_you',
              lang,
            ),
            legal_line_1: await this.i18n.translate(
              'shipment.email.footer_contact',
              lang,
            ),
            legal_line_2:
              'RCCM: CD/BN/RCCM/26-B-223 - N Tel : +243 991 225 122 - Email: contact@favorhelp.cd',
            legal_line_3: await this.i18n.translate(
              'shipment.email.official_document',
              lang,
            ),

            email: await this.i18n.translate('shipment.email.email', lang),
            website: await this.i18n.translate(
              'shipment.email.website',
              lang,
            ),
            invoice: await this.i18n.translate(
              'shipment.email.invoice',
              lang,
            ),
            package_details: await this.i18n.translate(
              'shipment.email.package_details',
              lang,
            ),

            shipment_invoice: await this.i18n.translate(
              'shipment.shipment_invoice',
              lang,
            ),
            number: await this.i18n.translate('shipment.number', lang),
            designation: await this.i18n.translate(
              'shipment.designation',
              lang,
            ),
            amount: await this.i18n.translate('shipment.amount', lang),
            unit_price: await this.i18n.translate(
              'shipment.unit_price',
              lang,
            ),
            payment_method: await this.i18n.translate(
              'shipment.payment_method',
              lang,
            ),
            cash: await this.i18n.translate('shipment.cash', lang),
            total_ht: await this.i18n.translate('shipment.total_ht', lang),
            vat: await this.i18n.translate('shipment.vat', lang),
            total_ttc: await this.i18n.translate(
              'shipment.total_ttc',
              lang,
            ),
            shipping_service: await this.i18n.translate(
              'shipment.shipping_service',
              lang,
            ),
            status_paid: await this.i18n.translate(
              'shipment.status_paid',
              lang,
            ),
            status_unpaid: await this.i18n.translate(
              'shipment.status_unpaid',
              lang,
            ),

            // Nouvelles clés pour les notes de conditions
            invoice_notes_title: await this.i18n.translate(
              'shipment.invoice_notes_title',
              lang,
            ),
            invoice_note_1: await this.i18n.translate(
              'shipment.invoice_note_1',
              lang,
            ),
            invoice_note_2: await this.i18n.translate(
              'shipment.invoice_note_2',
              lang,
            ),
            invoice_note_3: await this.i18n.translate(
              'shipment.invoice_note_3',
              lang,
            ),
          },
        };

        // LOG 4 : Ce qu'on envoie au helper
        console.log('============================================');
        console.log('[Invoice] ETAPE 4 - emailContext prête');
        console.log('============================================');
        console.log(
          '   invoiceConfig présent ? :',
          !!notificationOptions.emailContext.invoiceConfig,
        );
        console.log(
          '   invoiceConfig.logo      :',
          notificationOptions.emailContext.invoiceConfig?.logo,
        );
        console.log(
          '   invoiceConfig.email     :',
          notificationOptions.emailContext.invoiceConfig?.email,
        );
        console.log(
          '   invoiceConfig.phone     :',
          notificationOptions.emailContext.invoiceConfig?.phone,
        );
        console.log(
          '   invoiceConfig.address   :',
          notificationOptions.emailContext.invoiceConfig?.address,
        );
        console.log(
          '   invoiceConfig.rccm      :',
          notificationOptions.emailContext.invoiceConfig?.rccm,
        );
        console.log(
          '   invoiceConfig.website   :',
          notificationOptions.emailContext.invoiceConfig?.website,
        );
        console.log('============================================');
      }

      // ============================================================
      // SMS - Vérification du quota AVANT l'envoi
      // ============================================================
      if (hasPhone) {
        notificationOptions.phoneNumber = currentUser.phone;
        notificationOptions.smsBody = await this.i18n.translate(
          'shipment.sms.created_body',
          lang,
          {
            trackingNumber: shipment.trackingNumber,
          },
        );
        notificationOptions.smsCategory = SmsCategory.SHIPMENT;
        notificationOptions.smsReferenceId = shipment.id;
        notificationOptions.smsReferenceType = 'SHIPMENT_CREATED';
        // ✅ Pas de copie du SMS en texte libre sur WhatsApp : le template shipment_created part à part
        notificationOptions.smsWhatsappText = false;
      }

      // Envoi (push + SMS + email)
      console.log('[Invoice] Envoi via pushNotificationHelper.sendAll...');
      await this.pushNotificationHelper.sendAll(notificationOptions);
      console.log('[Invoice] sendAll terminé');

      // ============================================================
      // Notifier les companies
      // ============================================================
      for (const companyInfo of companiesToNotify) {
        if (companyInfo.company) {
          await this.notificationsService.notifyShipmentCreatedForCompany(
            companyInfo.companyId,
            shipment.id,
            shipment.trackingNumber,
            shipment.status,
            companyInfo.type,
            companyInfo.company,
          );
        }
      }

      // ============================================================
      // WhatsApp : template shipment_created avec le lien de la facture,
      // uniquement si le propriétaire a déjà eu une session (il utilise l'appli).
      // ============================================================
      void this.sendShipmentCreatedWhatsApp(shipment, currentUser).catch(() => undefined);

      // ============================================================
      // Notification in-app (sans relais WhatsApp générique)
      // ============================================================
      const createdMessage = await this.i18n.translate('shipment.inapp.created_message', lang, {
        trackingNumber: shipment.trackingNumber,
      });

      await this.notificationHelper.sendNotification(
        this.notificationsService,
        currentUser.id,
        NotificationType.SHIPMENT_CREATED,
        lang,
        {
          trackingNumber: shipment.trackingNumber,
          status: shipment.status,
          message: createdMessage,
        },
        'SHIPMENT',
        shipment.id,
        { skipWhatsApp: true },
      );
    } catch (error) {
      console.error('Erreur dans processShipmentNotifications:', error);
    }
  }

  /**
   * ✅ Lien public de la facture d'un shipment :
   *    SHIPMENT_TRACKING_URL (.env) + base64(id du shipment).
   *    Ex. https://test.favorhelp.com/livraison/i.NGM3MWNh...
   *    Retourne null si la variable n'est pas configurée.
   */
  private buildShipmentInvoiceLink(shipmentId: string): string | null {
    const base = (process.env.SHIPMENT_TRACKING_URL || '').trim();
    if (!base || !shipmentId) return null;
    return base + Buffer.from(String(shipmentId), 'utf8').toString('base64');
  }

  /** ✅ L'utilisateur a-t-il déjà eu au moins une session (= il utilise l'application) ? */
  private async userHasEverHadSession(userId: string): Promise<boolean> {
    if (!userId) return false;
    try {
      const rows = await this.dataSource.query('SELECT 1 FROM user_sessions WHERE userId = ? LIMIT 1', [userId]);
      return Array.isArray(rows) && rows.length > 0;
    } catch (err) {
      console.error('[Shipment] Vérification de session impossible :', err);
      return false;
    }
  }

  /**
   * 📲 WhatsApp de création d'un shipment via le TEMPLATE approuvé (pas de texte libre).
   *  - Envoyé seulement si le propriétaire a déjà eu une session et si le lien est configuré.
   *  - Template : ligne SHIPMENT_CREATED de whatsapp_templates (nom, langue, actif, bouton),
   *    sinon .env WHATSAPP_SHIPMENT_CREATED_TEMPLATE (défaut shipment_created) / _LANG (défaut fr).
   *  - Variables, dans l'ordre du template Meta (.env, séparées par des virgules) :
   *      WHATSAPP_SHIPMENT_CREATED_BODY   (défaut « nom,colis,lien »)
   *      WHATSAPP_SHIPMENT_CREATED_BUTTON (défaut « code » si le template a un bouton, sinon vide)
   *    Valeurs possibles : nom, colis, lien, code (= id du shipment en base64), statut.
   */
  private async sendShipmentCreatedWhatsApp(shipment: Shipment, owner: UserEntity): Promise<boolean> {
    // ✅ Chaque issue est enregistrée sur le shipment (invoiceSendStatus / invoiceSentAt / invoiceSendNote)
    const notSent = async (note: string) => {
      await this.setInvoiceSendStatus(shipment.id, 'NOT_SENT', note);
      return false;
    };
    try {
      if (!this.whatsappService.isEnabled()) return await notSent('WhatsApp désactivé côté serveur');
      if (!owner?.id) return await notSent('Client introuvable');
      if (!owner?.phone) return await notSent('Client sans numéro de téléphone');

      const link = this.buildShipmentInvoiceLink(shipment.id);
      if (!link) return await notSent('Lien de facture non configuré (SHIPMENT_TRACKING_URL)');
      if (!(await this.userHasEverHadSession(owner.id))) {
        return await notSent("Client sans session : n'utilise pas encore l'application");
      }

      // Réglage utilisateur : WhatsApp désactivé → pas d'envoi
      const rows = await this.dataSource.query('SELECT whatsappEnabled FROM users WHERE id = ? LIMIT 1', [owner.id]);
      if (Array.isArray(rows) && rows[0] && Number(rows[0].whatsappEnabled) === 0) {
        return await notSent('Le client a désactivé WhatsApp');
      }

      const cfg = this.whatsappTemplates.getConfig('SHIPMENT_CREATED');
      if (cfg && !cfg.enabled) return await notSent('Modèle WhatsApp SHIPMENT_CREATED désactivé par l\'admin');
      const templateName = cfg?.templateName || process.env.WHATSAPP_SHIPMENT_CREATED_TEMPLATE || 'shipment_created';
      const langCode = cfg?.languageCode || process.env.WHATSAPP_SHIPMENT_CREATED_LANG || 'fr';

      const clean = (v: any) => String(v ?? '').replace(/\s+/g, ' ').trim();
      const values: Record<string, string> = {
        nom: clean(owner.fullName) || clean(owner.phone),
        colis: clean(shipment.trackingNumber),
        lien: link,
        code: Buffer.from(String(shipment.id), 'utf8').toString('base64'),
        statut: clean(shipment.status),
      };
      const keys = (raw: string | undefined, def: string) =>
        (raw !== undefined ? raw : def).split(',').map((k) => k.trim()).filter(Boolean);

      const bodyKeys = keys(process.env.WHATSAPP_SHIPMENT_CREATED_BODY, 'nom,colis,lien');
      const buttonKeys = keys(process.env.WHATSAPP_SHIPMENT_CREATED_BUTTON, cfg?.hasButton ? 'code' : '');

      const components: any[] = [];
      if (bodyKeys.length) {
        components.push({
          type: 'body',
          parameters: bodyKeys.map((k) => ({ type: 'text', text: values[k] ?? '' })),
        });
      }
      if (buttonKeys.length) {
        components.push({
          type: 'button',
          sub_type: 'url',
          index: '0',
          parameters: [{ type: 'text', text: values[buttonKeys[0]] ?? '' }],
        });
      }

      const ok = await this.whatsappService.sendTemplate(owner.phone, templateName, langCode, components);
      if (ok) {
        await this.setInvoiceSendStatus(shipment.id, 'SENT_WHATSAPP', `WhatsApp envoyé au ${clean(owner.phone)}`);
      } else {
        await this.setInvoiceSendStatus(shipment.id, 'FAILED', `Meta a refusé le message « ${templateName} » (voir les logs)`);
      }
      return ok;
    } catch (err: any) {
      console.error('[Shipment] WhatsApp shipment_created non envoyé :', err);
      await this.setInvoiceSendStatus(shipment.id, 'FAILED', String(err?.message || err).slice(0, 250));
      return false;
    }
  }

  /** ✅ Met à jour le suivi d'envoi de la facture (sans jamais bloquer le flux principal) */
  private async setInvoiceSendStatus(shipmentId: string, status: string, note?: string | null) {
    try {
      const sent = status === 'SENT_WHATSAPP' || status === 'SENT_MANUAL';
      await this.dataSource.query(
        'UPDATE shipments SET invoiceSendStatus = ?, invoiceSentAt = ?, invoiceSendNote = ? WHERE id = ?',
        [status, sent ? new Date() : null, note ? String(note).slice(0, 255) : null, shipmentId],
      );
    } catch (err) {
      console.error('[Shipment] Suivi facture non enregistré :', err);
    }
  }

  // ============================================================
  // 🧾 FACTURES : liste « à envoyer », marquage manuel, relance WhatsApp
  // ============================================================

  /** Contrôle d'accès : super admin = tout ; sinon le shipment doit concerner l'entreprise active */
  private async assertInvoiceAccess(currentUser: UserEntity, shipmentId: string) {
    const isSuperAdmin = ['SUPER ADMIN', 'SUPER_ADMIN'].includes(String(currentUser.role).toUpperCase());
    const rows = await this.dataSource.query(
      'SELECT id, trackingNumber, userId, status, pickupCompanyId, shippingCompanyId, deliveryCompanyId FROM shipments WHERE id = ? LIMIT 1',
      [shipmentId],
    );
    const s = rows?.[0];
    if (!s) throw new NotFoundException('Shipment introuvable');
    if (!isSuperAdmin) {
      const cid = currentUser.activeCompanyId;
      if (!cid || ![s.pickupCompanyId, s.shippingCompanyId, s.deliveryCompanyId].includes(cid)) {
        throw new ForbiddenException("Ce shipment ne concerne pas votre entreprise");
      }
    }
    return s;
  }

  /** L'agent indique que la facture a été envoyée à la main */
  async markInvoiceSentManually(currentUser: UserEntity, shipmentId: string, note?: string) {
    await this.assertInvoiceAccess(currentUser, shipmentId);
    const who = String(currentUser.fullName || currentUser.phone || currentUser.id).trim();
    const text = `Envoyée à la main par ${who}${note ? ` : ${String(note).trim()}` : ''}`;
    await this.setInvoiceSendStatus(shipmentId, 'SENT_MANUAL', text);
    return { message: 'Facture marquée comme envoyée', data: { id: shipmentId, invoiceSendStatus: 'SENT_MANUAL', invoiceSendNote: text.slice(0, 255) } };
  }

  /** Relance le WhatsApp automatique (ex. le client vient de créer son compte) */
  async resendInvoiceWhatsApp(currentUser: UserEntity, shipmentId: string) {
    const s = await this.assertInvoiceAccess(currentUser, shipmentId);
    if (!s.userId) {
      await this.setInvoiceSendStatus(shipmentId, 'NOT_SENT', 'Client introuvable');
      throw new BadRequestException("Ce shipment n'a pas de client associé");
    }
    const users = await this.dataSource.query('SELECT id, fullName, phone FROM users WHERE id = ? LIMIT 1', [s.userId]);
    const owner = users?.[0];
    const ok = await this.sendShipmentCreatedWhatsApp(
      { id: s.id, trackingNumber: s.trackingNumber, status: s.status } as Shipment,
      owner as UserEntity,
    );
    const after = await this.dataSource.query(
      'SELECT invoiceSendStatus, invoiceSentAt, invoiceSendNote FROM shipments WHERE id = ? LIMIT 1',
      [shipmentId],
    );
    return {
      message: ok ? 'Facture envoyée par WhatsApp' : "La facture n'a pas pu être envoyée par WhatsApp",
      data: { id: shipmentId, ...(after?.[0] ?? {}) },
    };
  }

  /**
   * 💵 Shipment marqué « payé » (isPaid = true) à la création ou à la modification par l'admin :
   * le reste à payer (prix d'expédition - déjà payé) est enregistré comme un versement MANUEL,
   * dans la branche ACTIVE de l'admin connecté. Le shipment passe PAID (payé = dû, reste = 0).
   * Pas d'écriture d'opération ici (l'opération de la création admin est déjà enregistrée par le flux existant).
   */
  private async recordAutoPaidVersement(shipmentId: string, currentUser: UserEntity, origin: 'CREATION' | 'MODIFICATION') {
    const r2 = (n: any) => Math.round((Number(n) || 0) * 100) / 100;
    try {
      // Branche active de l'admin connecté (avec sa ville)
      const ub = currentUser?.id ? await this.dataSource.query('SELECT activeBranchId FROM users WHERE id = ? LIMIT 1', [currentUser.id]) : [];
      const branchId: string | null = (currentUser as any)?.activeBranchId || ub[0]?.activeBranchId || null;
      let branchName: string | null = null;
      if (branchId) {
        const b = await this.dataSource.query(
          'SELECT b.name, c.name AS city FROM branches b LEFT JOIN cities c ON c.id = b.cityId WHERE b.id = ? LIMIT 1',
          [branchId],
        );
        if (b[0]) branchName = b[0].city && String(b[0].city).toLowerCase() !== String(b[0].name).toLowerCase() ? `${b[0].name} (${b[0].city})` : b[0].name;
      }
      await this.dataSource.transaction(async (m) => {
        const s = await m.findOne(Shipment, { where: { id: shipmentId }, lock: { mode: 'pessimistic_write' } });
        if (!s) return;
        const due = r2(s.shippingPrice);
        const sum = await m.query('SELECT COALESCE(SUM(amount),0) AS s FROM shipment_payments WHERE shipmentId = ? AND status = ?', [s.id, ShipmentPaymentStatus.SUCCESS]);
        const already = r2(sum[0]?.s);
        const rest = r2(due - already);
        if (rest > 0) {
          await m.save(
            ShipmentPaymentEntity,
            m.create(ShipmentPaymentEntity, {
              reference: `SPY-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 1_000_000).toString().padStart(6, '0')}`,
              shipmentId: s.id,
              amount: rest,
              currency: s.currency || 'USD',
              method: ShipmentPaymentMethod.MANUAL,
              provider: 'MANUAL',
              status: ShipmentPaymentStatus.SUCCESS,
              paidAt: new Date(),
              branchId: branchId && branchName ? branchId : null,
              branchName,
              note: origin === 'CREATION' ? 'Shipment créé comme payé' : 'Shipment marqué payé (modification)',
              collectedById: currentUser?.id ?? null,
            }),
          );
        }
        await m.update(Shipment, { id: s.id }, { amountPaid: Math.max(already + Math.max(rest, 0), due), balanceDue: 0, paymentStatus: 'PAID' } as any);
      });
    } catch (e: any) {
      console.error(`[Shipment] Versement automatique (isPaid) non enregistré pour ${shipmentId} :`, e?.message);
    }
  }

  private generateOperationReference(): string {
    const now = Date.now().toString(36).toUpperCase();
    const random = Math.floor(Math.random() * 1_000_000).toString().padStart(6, '0');
    return `OP-${now}-${random}`;
  }
  private async getOrCreateLoyaltyAccount(userId: string): Promise<UserLoyaltyEntity> {
    // ✅ 1. VÉRIFIER SI ÇA EXISTE
    const existingLoyalty = await this.userLoyaltyRepo.findOne({
      where: { userId },
    });

    // ✅ 2. SI EXISTE → NE PAS CRÉER, RETOURNER
    if (existingLoyalty) {
      return existingLoyalty;
    }

    // ✅ 3. SINON → GÉNÉRER UN CODE UNIQUE ET CRÉER
    let code: string;
    let exists: UserLoyaltyEntity | null = null;
    let attempts = 0;
    const maxAttempts = 10;

    do {
      code = Math.floor(10000000 + Math.random() * 90000000).toString();
      exists = await this.userLoyaltyRepo.findOne({
        where: { loyaltyCode: code },
      });
      attempts++;
    } while (exists && attempts < maxAttempts);

    if (exists) {
      code = Date.now().toString().slice(-8);
    }

    const loyalty = this.userLoyaltyRepo.create({
      userId,
      loyaltyCode: code,
      pointsBalance: 0,
      pointsTotalEarned: 0,
      pointsTotalSpent: 0,
      currentTier: LoyaltyTier.BRONZE,
      isActive: true,
    });

    try {
      return await this.userLoyaltyRepo.save(loyalty);
    } catch (error: any) {
      // âœ… 4. Si erreur de doublon (concurrence) â†’ retourner l'existant
      if (error.code === 'ER_DUP_ENTRY' || error.message?.includes('Duplicate')) {
        const existing = await this.userLoyaltyRepo.findOne({
          where: { userId },
        });
        if (existing) return existing;
      }
      throw error;
    }
  }

  // ----------------------------------------------------------------------
  // MÉTHODES PUBLIQUES
  // ----------------------------------------------------------------------
  async generateShipmentInvoiceByTrackingNumber(
    trackingNumber: string,
    lang: string = 'fr',
  ): Promise<{ pdfBuffer: Buffer; message: string }> {
    // 1. Récupérer le shipment avec toutes ses relations
    const shipment = await this.shipmentRepo.findOne({
      where: { trackingNumber },
      relations: [
        'package',
        'pickupTransportType',
        'user',
        'fournisseur',
        'trackings',
        'ltaShipments',
        'deliveryAddress',
        'pickupCompany',
        'shippingCompany',
        'deliveryCompany',
      ],
    });

    if (!shipment) {
      throw new NotFoundException(
        await this.i18n.translate('shipment.error.not_found', lang, {
          id: trackingNumber,
        }),
      );
    }

    // ✅ Versements de l'expédition (paiements partiels) : affichés sur la facture
    try {
      (shipment as any).partialPayments = await this.dataSource.query(
        `SELECT sp.reference, sp.amount, sp.currency, sp.method, sp.provider, sp.transactionReference, sp.paidAt, sp.createdAt,
                COALESCE(b.name, sp.branchName) AS branchName, c.name AS branchCity
           FROM shipment_payments sp
           LEFT JOIN branches b ON b.id = sp.branchId COLLATE utf8mb4_unicode_ci
           LEFT JOIN cities c ON c.id = b.cityId COLLATE utf8mb4_unicode_ci
          WHERE sp.shipmentId = ? AND sp.status = 'SUCCESS' ORDER BY COALESCE(sp.paidAt, sp.createdAt) ASC`,
        [shipment.id],
      );
    } catch {
      (shipment as any).partialPayments = [];
    }

    // ============================================================
    // âœ… CHARGER LA CONFIG DE FACTURE
    // Priorité : shippingCompany > pickupCompany > deliveryCompany
    // ============================================================
    let mainCompanyId: string | null = null;
    if (shipment.shippingCompanyId) {
      mainCompanyId = shipment.shippingCompanyId;
    } else if (shipment.pickupCompanyId) {
      mainCompanyId = shipment.pickupCompanyId;
    } else if (shipment.deliveryCompanyId) {
      mainCompanyId = shipment.deliveryCompanyId;
    }

    console.log('ðŸ” ============================================');
    console.log('ðŸ” [Invoice] ÉTAPE 1 — IDs des companies');
    console.log('ðŸ” ============================================');
    console.log('   shipment.pickupCompanyId   :', shipment.pickupCompanyId);
    console.log('   shipment.shippingCompanyId :', shipment.shippingCompanyId);
    console.log('   shipment.deliveryCompanyId :', shipment.deliveryCompanyId);
    console.log('   â†’ mainCompanyId retenu     :', mainCompanyId);
    console.log('ðŸ” ============================================');

    let invoiceConfig: InvoiceConfigurationEntity | null = null;
    if (mainCompanyId) {
      invoiceConfig = await this.invoiceConfigRepo.findOne({
        where: { companyId: mainCompanyId },
      });

      console.log('ðŸ” ============================================');
      console.log('ðŸ” [Invoice] ÉTAPE 2 — Config chargée depuis la BDD');
      console.log('ðŸ” ============================================');
      console.log('   trouvée ?  :', !!invoiceConfig);
      if (invoiceConfig) {
        console.log('   id         :', invoiceConfig.id);
        console.log('   companyId  :', invoiceConfig.companyId);
        console.log('   logo       :', invoiceConfig.logo);
        console.log('   email      :', invoiceConfig.email);
        console.log('   phone      :', invoiceConfig.phone);
        console.log('   address    :', invoiceConfig.address);
        console.log('   rccm       :', invoiceConfig.rccm);
        console.log('   website    :', invoiceConfig.website);
      }
      console.log('ðŸ” ============================================');
    } else {
      console.log('âš ï¸ [Invoice] Aucun mainCompanyId → pas de config à charger');
    }

    // 2. Préparer les traductions pour le template
    const emailTranslations = {
      shipment_title: await this.i18n.translate('shipment.email.confirmation_title', lang),
      shipment_invoice: await this.i18n.translate('shipment.shipment_invoice', lang),
      shipment: await this.i18n.translate('shipment.email.waybill', lang),
      tracking: await this.i18n.translate('shipment.email.tracking_number', lang),
      date: await this.i18n.translate('shipment.email.date', lang),
      number: await this.i18n.translate('shipment.number', lang),

      status_pending: await this.i18n.translate('shipment.status.pending', lang),
      status_in_transit: await this.i18n.translate('shipment.status.in_transit', lang),
      status_delivered: await this.i18n.translate('shipment.status.delivered', lang),
      status_cancelled: await this.i18n.translate('shipment.status.cancelled', lang),

      package_details: await this.i18n.translate('shipment.email.package_details', lang),
      description: await this.i18n.translate('shipment.email.description', lang),
      quantity: await this.i18n.translate('shipment.email.quantity', lang),
      weight: await this.i18n.translate('shipment.email.weight', lang),
      value: await this.i18n.translate('shipment.email.value', lang),
      fragile: await this.i18n.translate('shipment.email.fragile', lang),
      dimensions: await this.i18n.translate('shipment.email.dimensions', lang),

      yes: await this.i18n.translate('common.yes', lang),
      no: await this.i18n.translate('common.no', lang),

      designation: await this.i18n.translate('shipment.designation', lang),
      unit_price: await this.i18n.translate('shipment.unit_price', lang),
      amount: await this.i18n.translate('shipment.amount', lang),

      pickup: await this.i18n.translate('shipment.email.pickup_service', lang),
      shipping: await this.i18n.translate('shipment.email.shipping_service', lang),
      delivery: await this.i18n.translate('shipment.email.delivery_address', lang),
      from: await this.i18n.translate('shipment.email.from', lang),
      to: await this.i18n.translate('shipment.email.to', lang),
      contact: await this.i18n.translate('shipment.email.contact', lang),
      phone: await this.i18n.translate('shipment.email.phone', lang),
      address: await this.i18n.translate('shipment.email.address', lang),

      payment_method: await this.i18n.translate('shipment.payment_method', lang),
      cash: await this.i18n.translate('shipment.cash', lang),
      total_ht: await this.i18n.translate('shipment.total_ht', lang),
      vat: await this.i18n.translate('shipment.vat', lang),
      total_ttc: await this.i18n.translate('shipment.total_ttc', lang),

      notes_conditions: await this.i18n.translate('shipment.email.note_pdf', lang),
      shipment_note_1: await this.i18n.translate('shipment.email.keep_document', lang),
      shipment_note_2: await this.i18n.translate('shipment.email.present_on_pickup', lang),
      thank_you_footer: await this.i18n.translate('shipment.email.thank_you', lang),
      legal_line_1: await this.i18n.translate('shipment.email.footer_contact', lang),
      legal_line_2: 'RCCM: CD/BN/RCCM/26-B-223 — N°Tel : +243 991 225 122 — Email: contact@favorhelp.cd',
      legal_line_3: await this.i18n.translate('shipment.email.official_document', lang),

      status_paid: await this.i18n.translate('shipment.status_paid', lang),
      status_unpaid: await this.i18n.translate('shipment.status_unpaid', lang),

      // ✅ Nouvelles clés pour les notes de conditions
      invoice_notes_title: await this.i18n.translate('shipment.invoice_notes_title', lang),
      invoice_note_1: await this.i18n.translate('shipment.invoice_note_1', lang),
      invoice_note_2: await this.i18n.translate('shipment.invoice_note_2', lang),
      invoice_note_3: await this.i18n.translate('shipment.invoice_note_3', lang),
    };

    // âœ… Fallback user
    const templateUser = shipment.user
      ? shipment.user
      : {
        fullName: shipment.clientName || 'Client',
        email: '',
        phone: shipment.clientPhone || '',
      };

    console.log('ðŸ” [Invoice] ÉTAPE 3 — User du template :', {
      hasShipmentUser: !!shipment.user,
      fullName: templateUser.fullName,
      email: templateUser.email,
      phone: templateUser.phone,
    });

    // 3. Générer le PDF
    const pdfBuffer = await this.mailService.generatePdfFromTemplate('shipment.ejs', {
      shipment,
      package: shipment.package,
      user: templateUser,
      lang,
      translations: emailTranslations,
      invoiceConfig,
    });

    return {
      pdfBuffer,
      message: await this.i18n.translate('shipment.invoice_generated_success', lang),
    };
  }

  async create(
    createShipmentDto: CreateShipmentDto,
    currentUser: UserEntity,
    lang: string = 'fr',
    file?: Express.Multer.File,
  ): Promise<{ message: string; data: Shipment }> {
    const {
      pickupEnabled = false,
      shippingEnabled = false,
      deliveryEnabled = false,
      pickupTransportTypeId,
      pickupFrom,
      pickupTo,
      pickupContactName,
      pickupContactPhone,
      shippingFrom,
      shippingTo,
      paymentMethod,
      whatsapp_number,
      deliveryAddressId,
      description,
      external_quantity,
      weight,
      length,
      dimensions,
      internal_quantity,
      value,
      fragile,
      pickupCompanyId,
      shippingCompanyId,
      deliveryCompanyId,
    } = createShipmentDto;

    const validationErrors = await this.validateShipmentSections(createShipmentDto, lang);
    if (validationErrors.length > 0) {
      throw new BadRequestException(validationErrors);
    }

    const trackingNumber = TrackingNumberUtil.generate();
    const shipment = new Shipment();
    // ✅ Devise des prix (USD par défaut)
    shipment.currency = resolveShipmentCurrency(createShipmentDto.currency, null, await this.i18n.translate('shipment.error.invalid_currency', lang, { currency: String(createShipmentDto.currency ?? '') }));

    if (pickupEnabled && shippingEnabled) {
      shipment.status = ShipmentStatus.PENDING;
    } else if (pickupEnabled) {
      shipment.status = ShipmentStatus.PENDING;
    } else if (shippingEnabled) {
      shipment.status = ShipmentStatus.AT_ORIGIN_AGENCY;
    } else {
      shipment.status = ShipmentStatus.PENDING;
    }

    shipment.trackingNumber = trackingNumber;
    shipment.userId = currentUser.id;
    shipment.pickupEnabled = pickupEnabled;
    shipment.shippingEnabled = shippingEnabled;
    shipment.deliveryEnabled = deliveryEnabled;
    shipment.whatsapp_number = whatsapp_number;
    shipment.paymentMethod = paymentMethod;

    // RÉCUPÉRER ET ASSIGNER LE CODE DE FIDÉLITÉ DE L'UTILISATEUR CONNECTÉ
    if (currentUser.id) {
      const userLoyalty = await this.userLoyaltyRepo.findOne({
        where: { userId: currentUser.id, isActive: true },
      });
      if (userLoyalty) {
        shipment.loyaltyCode = userLoyalty.loyaltyCode;
      }
    }

    if (pickupCompanyId) shipment.pickupCompanyId = pickupCompanyId;
    if (shippingCompanyId) shipment.shippingCompanyId = shippingCompanyId;
    if (deliveryCompanyId) shipment.deliveryCompanyId = deliveryCompanyId;

    if (pickupEnabled) {
      if (pickupFrom) shipment.pickupFrom = pickupFrom;
      if (pickupTo) shipment.pickupTo = pickupTo;
      if (pickupContactName) shipment.pickupContactName = pickupContactName;
      if (pickupContactPhone) shipment.pickupContactPhone = pickupContactPhone;
      if (pickupTransportTypeId) {
        const pickupTransport = await this.transportRepo.findOne({
          where: { id: pickupTransportTypeId },
        });
        if (!pickupTransport) {
          throw new NotFoundException(
            await this.i18n.translate('shipment.error.transport_not_found', lang, { id: pickupTransportTypeId }),
          );
        }
        shipment.pickupTransportType = pickupTransport;
        shipment.pickupTransportTypeId = pickupTransportTypeId;
      }
    }

    if (shippingEnabled) {
      if (shippingFrom) shipment.shippingFrom = shippingFrom;
      if (shippingTo) shipment.shippingTo = shippingTo;
    }

    if (deliveryEnabled && deliveryAddressId) {
      shipment.deliveryAddressId = deliveryAddressId;
    }

    // ✅ Ramassage tarifé (même logique que les colis) : prix selon le poids + paiement
    let pickupAttemptId: string | null = null; // trace du paiement Mobile Money (payment_attempts)
    if (pickupEnabled) {
      await this.resolveShipmentPickup(createShipmentDto, weight, shipment, lang);
      // ✅ Paiement EN LIGNE (FPAY / Mobile Money) : débité AVANT la création.
      //    Si le paiement échoue → on NE crée PAS le shipment (comme les commandes).
      pickupAttemptId = await this.chargePickupOnlineOrFail(shipment, createShipmentDto, currentUser);
    }

    // ✅ Image du colis (ramassage) : upload et rattachement si un fichier est fourni
    if (file) {
      try {
        const uploadedFile = await this.filesService.uploadFile(file, 'shipment', 'product');
        shipment.image = uploadedFile.data;
      } catch (err: any) {
        console.warn('Upload image colis (ramassage) échoué:', err?.message);
      }
    }

    const savedShipment = await this.shipmentRepo.save(shipment);
    // ✅ Paiement du ramassage relié au colis créé
    if (pickupAttemptId) await this.pawapayService.markAttemptUsed(pickupAttemptId, savedShipment.id).catch(() => undefined);

    // 🌍 Capture géographique (Phase 3) : pays d'origine du colis (best-effort, ne bloque jamais)
    if (currentUser?.id && savedShipment.pickupCountryId) {
      void this.notifIntel.recordCountry(currentUser.id, savedShipment.pickupCountryId, 'shipment_from');
    }

    if (!description || external_quantity === undefined) {
      throw new BadRequestException(
        await this.i18n.translate('shipment.error.package_fields_required', lang),
      );
    }

    const packageEntity = this.packageRepo.create({
      description,
      external_quantity,
      weight,
      length,
      dimensions,
      internal_quantity,
      value,
      fragile: fragile ?? false,
      shipment: { id: savedShipment.id } as any,
    });
    await this.packageRepo.save(packageEntity);

    const relations = [
      'package',
      'pickupTransportType',
      'user',
      'trackings',
      'ltaShipments',
      'deliveryAddress',
      'pickupCompany',
      'shippingCompany',
      'deliveryCompany',
    ];

    const shipmentWithRelations = await this.shipmentRepo.findOneOrFail({
      where: { id: savedShipment.id },
      relations,
    });

    // Le SMS est envoyé à l'intérieur de processShipmentNotifications,
    // protégé par consumeSmsQuota (voir MODIFICATION 4)
    this.processShipmentNotifications(shipmentWithRelations, packageEntity, currentUser, lang).catch((err) =>
      console.error('Erreur notifications colis:', err),
    );

    // ✅ Ramassage : prévenir / appeler les livreurs de la branche de la VILLE choisie.
    //    (Livreurs rattachés à une branche, branche rattachée à une ville = pickupCityId.)
    if (pickupEnabled && savedShipment.pickupCityId) {
      void this.branchDeliveryService.notifyNewPickup(
        { id: savedShipment.id, trackingNumber: savedShipment.trackingNumber, userId: savedShipment.userId },
        [savedShipment.pickupCityId],
        null,
        lang,
      );
    }

    return {
      message: await this.i18n.translate('shipment.create_success', lang),
      data: shipmentWithRelations,
    };
  }

  /**
   * ✅ Ramassage tarifé d'un shipment (même logique que les colis).
   *  - Prix calculé/validé via le service des tarifs selon le POIDS ;
   *  - 400 si pickupPrice envoyé et ne correspond pas au tarif ;
   *  - PAID_TO_SUPPLIER → statut PAID ; sinon PENDING ;
   *  - pickupPrice inclus dans totalPrice.
   */
  private async resolveShipmentPickup(
    dto: CreateShipmentDto,
    weight: number | undefined,
    shipment: Shipment,
    lang: string,
  ): Promise<void> {
    const hasPickup =
      !!dto.pickupCountryId || dto.pickupPrice != null || !!dto.pickupPaymentTiming;
    if (!hasPickup) return;

    shipment.pickupCountryId = dto.pickupCountryId ?? null;
    shipment.pickupCityId = dto.pickupCityId ?? null;
    // Poids déclaré par le client (référence du devis initial)
    shipment.declaredWeight = weight != null ? Number(weight) : null;

    if (dto.pickupCountryId) {
      const { data } = await this.pickupTariffService.quote({
        countryId: dto.pickupCountryId,
        cityId: dto.pickupCityId,
        weight: Number(weight ?? 0),
      });
      const expected = Number(data.price);
      const tariffCurrency = String(data.currency ?? '').trim().toUpperCase();
      const sentCurrency = String(dto.currency ?? '').trim().toUpperCase();
      // ✅ On ne compare les montants que s'ils sont dans LA MÊME devise.
      //    Le front affiche/convertit souvent le tarif dans la devise de l'opération
      //    (ex. tarif 2 USD → 1240 XOF) : comparer 1240 à 2 en brut rejetterait à tort.
      //    Devises différentes = montants incomparables → on ne bloque plus ici.
      const sameCurrency = !sentCurrency || sentCurrency === tariffCurrency;
      if (
        sameCurrency &&
        dto.pickupPrice != null &&
        Math.abs(Number(dto.pickupPrice) - expected) > 0.009
      ) {
        throw new BadRequestException(
          `Le prix de ramassage (${dto.pickupPrice}) ne correspond pas au tarif pour ${weight} kg : attendu ${expected} ${data.currency}.`,
        );
      }
      // Même devise → on garde le tarif serveur (anti-fraude) si rien n'est envoyé.
      // Devise différente → on garde le montant converti envoyé par le front.
      shipment.pickupPrice = dto.pickupPrice != null ? Number(dto.pickupPrice) : expected;
      shipment.pickupCurrency = sentCurrency || tariffCurrency; // devise commune `currency`
    } else if (dto.pickupPrice != null) {
      shipment.pickupPrice = Number(dto.pickupPrice);
      shipment.pickupCurrency = dto.currency ?? shipment.currency ?? 'USD';
    }

    if (dto.pickupPaymentMethod) shipment.pickupPaymentMethod = dto.pickupPaymentMethod;
    const timing = dto.pickupPaymentTiming ?? null;
    shipment.pickupPaymentTiming = timing;

    // ⚠️ pickupPaymentTiming = paiement AU FOURNISSEUR (marchandise), indépendant du frais de ramassage.
    //    - PAID_TO_SUPPLIER : déjà réglé au fournisseur → rien dû au fournisseur ;
    //    - PAY_ON_PICKUP    : pas encore réglé → on enregistre le montant dû au fournisseur.
    shipment.supplierAmountDue =
      timing === ShipmentPickupPaymentTiming.PAID_TO_SUPPLIER
        ? null
        : dto.supplierAmountDue != null
          ? Number(dto.supplierAmountDue)
          : null;

    // Le STATUT de paiement concerne le FRAIS DE RAMASSAGE uniquement :
    // il reste PENDING à la création et ne passe à PAID qu'après /pickup-payment.
    shipment.pickupPaymentStatus = ShipmentPickupPaymentStatus.PENDING;

    // Inclure le prix de ramassage dans le total
    if (shipment.pickupPrice != null) {
      shipment.totalPrice = Number(shipment.totalPrice ?? 0) + Number(shipment.pickupPrice);
    }
  }

  /**
   * ✅ Paiement EN LIGNE du frais de ramassage à la création (FPAY / Mobile Money),
   *    sur le modèle des commandes : le débit est déclenché AVANT la persistance ;
   *    s'il échoue, on lève une erreur → le shipment N'EST PAS créé.
   *    (CASH / BANK / MANUAL : rien ici, paiement au ramassage via /pickup-payment.)
   */
  private async chargePickupOnlineOrFail(
    shipment: Shipment,
    dto: CreateShipmentDto,
    currentUser: UserEntity,
  ): Promise<string | null> {
    const method = dto.pickupPaymentMethod;
    if (method !== PaymentMethod.FPAY && method !== PaymentMethod.MOBILE_MONEY) return null;

    const amount = shipment.pickupPrice != null ? Number(shipment.pickupPrice) : 0;
    if (!amount || amount <= 0) {
      throw new BadRequestException('Aucun montant de ramassage à payer.');
    }
    // ✅ Devise commune `currency` (comme partout), avec replis
    const currency = dto.currency || shipment.currency || shipment.pickupCurrency || 'USD';

    shipment.pickupPaymentMethod = method;

    if (method === PaymentMethod.FPAY) {
      if (!dto.pickupAccessToken) {
        throw new BadRequestException('access_token F-Pay requis pour payer le ramassage.');
      }
      const resp: any = await this.fpayService.makePayment(
        {
          amount,
          currency,
          description: `Ramassage ${shipment.trackingNumber}`,
          access_token: dto.pickupAccessToken,
        } as any,
        currentUser,
        'LOGISTIC',
      );
      if (resp?.data?.transaction?.status !== 'SUCCESS') {
        throw new BadRequestException("Paiement F-Pay du ramassage échoué : le colis n'a pas été créé.");
      }
      // F-Pay est synchrone : succès = frais de ramassage réglé.
      shipment.pickupPaymentReference = resp?.data?.transaction?.reference ?? null;
      shipment.pickupPaymentStatus = ShipmentPickupPaymentStatus.PAID;
      shipment.pickupPaidAt = new Date();
      return null;
    }

    // MOBILE_MONEY
    if (!dto.pickupProvider || !dto.pickupPhone) {
      throw new BadRequestException('Opérateur (provider) et numéro (phone) Mobile Money requis pour payer le ramassage.');
    }
    // 🛡️ Anti double débit : le colis n'existe pas encore → empreinte (utilisateur + montant + téléphone + ramassage)
    const result: any = await this.pawapayService.createDepositSimple(
      {
        amount: String(amount),
        currency,
        provider: dto.pickupProvider,
        phone: dto.pickupPhone,
      },
      undefined,
      {
        type: PaymentAttemptType.SHIPMENT_PICKUP,
        referenceLabel: (shipment as any).trackingNumber ?? null,
        userId: currentUser?.id ?? null,
        guard: true,
        fingerprint: PawapayServiceStatic.fingerprintOf([
          currentUser?.id,
          'SHIPMENT_PICKUP',
          Number(amount).toFixed(2),
          currency,
          dto.pickupPhone,
          dto.pickupProvider,
          JSON.stringify((dto as any).pickupAddress ?? (dto as any).pickupAddressId ?? ''),
        ]),
      },
    );
    shipment.pickupPaymentReference = result?.deposit?.depositId ?? null;
    const attemptId: string | null = result?.attemptId ?? null;

    // ✅ MÊME LOGIQUE QUE LES COMMANDES : on ne bloque que sur un échec DÉFINITIF.
    //    Tant que le client n'a pas saisi son PIN, l'opérateur renvoie un statut
    //    intermédiaire (ACCEPTED/PENDING/PROCESSING/WAITING) → le ramassage est créé
    //    en PENDING et confirmé ensuite (polling / rappel de statut), comme une commande.
    const depositStatus = String(result?.status || result?.finalStatus?.data?.status || '').toUpperCase();
    const failureReason = result?.failureReason || result?.finalStatus?.data?.failureReason;

    if (depositStatus === 'COMPLETED') {
      shipment.pickupPaymentStatus = ShipmentPickupPaymentStatus.PAID;
      shipment.pickupPaidAt = new Date();
    } else if (
      depositStatus === 'ACCEPTED' ||
      depositStatus === 'PENDING' ||
      depositStatus === 'PROCESSING' ||
      depositStatus === 'WAITING'
    ) {
      // En attente de la saisie du PIN par le client → ne bloque pas la création.
      shipment.pickupPaymentStatus = ShipmentPickupPaymentStatus.PENDING;
    } else {
      // REJECTED / FAILED / CANCELED / EXPIRED / TIMEOUT / inconnu → paiement définitivement KO.
      throw new BadRequestException(
        failureReason?.failureMessage ||
          result?.message ||
          "Paiement Mobile Money du ramassage échoué : le colis n'a pas été créé.",
      );
    }
    return attemptId;
  }

  /**
   * ✅ Encaissement du ramassage d'un shipment (PAY_ON_PICKUP).
   * Réservé au propriétaire du colis et aux admins. FPAY encaissé sur FAVOR LOGISTIQUE.
   */
  async collectPickupPayment(
    shipmentId: string,
    dto: CollectShipmentPickupPaymentDto,
    currentUser: UserEntity,
  ): Promise<{ message: string; data: Shipment }> {
    const shipment = await this.shipmentRepo.findOne({ where: { id: shipmentId } });
    if (!shipment) throw new NotFoundException('Colis introuvable.');

    // Propriétaire du colis ou admin uniquement
    // SUPER_ADMIN a tous les droits ; sinon seul le propriétaire du colis peut encaisser.
    const isSuperAdmin = currentUser.role === UserRole.SUPER_ADMIN;
    if (shipment.userId !== currentUser.id && !isSuperAdmin) {
      throw new ForbiddenException("Vous n'êtes pas autorisé à encaisser ce ramassage.");
    }
    // ✅ Deux cas :
    //  - frais de ramassage pas encore réglé (PENDING) → on encaisse pickupPrice ;
    //  - déjà réglé mais complément dû après constat du poids (pickupSurchargeDue > 0) → on encaisse le complément.
    const surcharge = shipment.pickupSurchargeDue != null ? Number(shipment.pickupSurchargeDue) : 0;
    const isSurchargePayment =
      shipment.pickupPaymentStatus === ShipmentPickupPaymentStatus.PAID && surcharge > 0;

    if (shipment.pickupPaymentStatus === ShipmentPickupPaymentStatus.PAID && !isSurchargePayment) {
      throw new BadRequestException('Le ramassage de ce colis est déjà réglé.');
    }

    const amount = isSurchargePayment
      ? surcharge
      : shipment.pickupPrice != null
        ? Number(shipment.pickupPrice)
        : 0;
    // ✅ Devise commune `currency` (comme partout), avec replis
    const currency = dto.currency || shipment.currency || shipment.pickupCurrency || 'USD';
    const label = isSurchargePayment
      ? `Complément ramassage ${shipment.trackingNumber}`
      : `Ramassage colis ${shipment.trackingNumber}`;
    let reference = dto.reference ?? null;

    // ✅ Déclencher le paiement selon la méthode choisie par le client.
    if (dto.method === PaymentMethod.FPAY) {
      if (!amount || amount <= 0) {
        throw new BadRequestException('Aucun montant de ramassage à encaisser pour ce colis.');
      }
      if (!dto.access_token) {
        throw new BadRequestException('access_token F-Pay requis pour un paiement FPAY.');
      }
      // Débit F-Pay encaissé sur le compte FAVOR LOGISTIQUE (clé FPAY_API_KEY_LOGISTIC)
      const resp: any = await this.fpayService.makePayment(
        {
          amount,
          currency,
          description: label,
          access_token: dto.access_token,
        } as any,
        currentUser,
        'LOGISTIC',
      );
      reference = resp?.data?.transaction?.reference ?? reference ?? null;
    } else if (dto.method === PaymentMethod.MOBILE_MONEY) {
      if (!amount || amount <= 0) {
        throw new BadRequestException('Aucun montant de ramassage à encaisser pour ce colis.');
      }
      if (!dto.provider || !dto.phone) {
        throw new BadRequestException('Opérateur (provider) et numéro (phone) requis pour Mobile Money.');
      }
      // Dépôt Mobile Money via Pawapay (synchronisé par polling)
      // 🛡️ Relié au colis + anti double débit (le complément de poids a son propre type)
      const result: any = await this.pawapayService.createDepositSimple(
        {
          amount: String(amount),
          currency,
          provider: dto.provider,
          phone: dto.phone,
        },
        undefined,
        {
          type: isSurchargePayment ? 'SHIPMENT_PICKUP_SURCHARGE' : PaymentAttemptType.SHIPMENT_PICKUP,
          referenceId: shipment.id,
          referenceLabel: (shipment as any).trackingNumber ?? shipment.id,
          userId: currentUser?.id ?? null,
          guard: true,
        },
      );
      if (!result?.success) {
        throw new BadRequestException(
          result?.message || "Le paiement Mobile Money du ramassage a échoué.",
        );
      }
      await this.pawapayService.markAttemptUsed(result?.attemptId, shipment.id).catch(() => undefined);
      reference = result?.deposit?.depositId ?? reference ?? null;
    }
    // CASH / BANK / MANUAL : encaissement enregistré (pas de passerelle)

    shipment.pickupPaymentMethod = dto.method;
    shipment.pickupPaymentStatus = ShipmentPickupPaymentStatus.PAID;
    shipment.pickupPaidAt = new Date();
    shipment.pickupPaymentReference = reference;
    // Complément encaissé → on le solde
    if (isSurchargePayment) shipment.pickupSurchargeDue = null;
    const saved = await this.shipmentRepo.save(shipment);
    return {
      message: isSurchargePayment ? 'Complément de ramassage encaissé.' : 'Paiement du ramassage encaissé.',
      data: saved,
    };
  }

  /**
   * ✅ Vérification du poids au ramassage : le poids CONSTATÉ par le livreur fait foi.
   *  - Réservé au rôle DELIVER et aux admins ;
   *  - Sous la tolérance (PICKUP_WEIGHT_TOLERANCE_KG, défaut 0,5 kg) : rien n'est recalculé ;
   *  - Sinon le frais de ramassage est recalculé depuis la table des tarifs et totalPrice ajusté ;
   *  - Si déjà payé : complément à encaisser (plus lourd) ou avoir à rembourser (plus léger).
   */
  async verifyPickupWeight(
    shipmentId: string,
    verifiedWeight: number,
    currentUser: UserEntity,
    lang: string = 'fr',
  ): Promise<{ message: string; data: Shipment }> {
    const shipment = await this.shipmentRepo.findOne({ where: { id: shipmentId } });
    if (!shipment) throw new NotFoundException('Colis introuvable.');

    // Constat du poids : le SUPER_ADMIN, le livreur de rôle DELIVER, le livreur ASSIGNÉ
    // à ce ramassage, ou tout collaborateur ayant la permission PICKUP sur la ville du ramassage
    // (le livreur peut faire le ramassage via la permission sans porter le rôle global DELIVER).
    const isSuperAdmin = currentUser.role === UserRole.SUPER_ADMIN;
    const isAssignedDeliverer =
      !!shipment.pickupDelivererId && shipment.pickupDelivererId === currentUser.id;
    let allowed = isSuperAdmin || isAssignedDeliverer || currentUser.role === UserRole.DELIVER;
    if (!allowed && shipment.pickupCityId) {
      allowed = await this.branchDeliveryService.isPickupEligible(currentUser.id, [shipment.pickupCityId]);
    }
    if (!allowed) {
      throw new ForbiddenException('Seul un livreur ou un super administrateur peut constater le poids.');
    }
    if (!shipment.pickupEnabled) {
      throw new BadRequestException("Ce colis n'a pas de ramassage.");
    }

    const vWeight = Number(verifiedWeight);
    shipment.verifiedWeight = vWeight;
    shipment.verifiedBy = currentUser.id;
    shipment.verifiedAt = new Date();

    const tolerance = Number(process.env.PICKUP_WEIGHT_TOLERANCE_KG) > 0 ? Number(process.env.PICKUP_WEIGHT_TOLERANCE_KG) : 0.5;
    const declared = shipment.declaredWeight != null ? Number(shipment.declaredWeight) : vWeight;

    // Écart sous la tolérance OU pas de zone (impossible de retarifer) → on enregistre seulement.
    if (Math.abs(vWeight - declared) <= tolerance || !shipment.pickupCountryId) {
      const saved = await this.shipmentRepo.save(shipment);
      return { message: 'Poids constaté enregistré (sans changement de tarif).', data: saved };
    }

    // ✅ Recalcul 100 % tarifaire : on compare le TARIF du poids constaté au TARIF du poids déclaré.
    const verifiedQuote = await this.pickupTariffService.quote({
      countryId: shipment.pickupCountryId,
      cityId: shipment.pickupCityId ?? undefined,
      weight: vWeight,
    });
    const declaredQuote = await this.pickupTariffService.quote({
      countryId: shipment.pickupCountryId,
      cityId: shipment.pickupCityId ?? undefined,
      weight: declared,
    });
    const after = Number(verifiedQuote.data.price); // tarif pour le poids constaté
    const declaredTariff = Number(declaredQuote.data.price); // tarif pour le poids déclaré
    const oldStored = shipment.pickupPrice != null ? Number(shipment.pickupPrice) : declaredTariff;
    // L'écart (complément / avoir) est la différence de TARIF entre les deux poids.
    const adjustment = Math.round((after - declaredTariff) * 100) / 100;

    // Le frais devient le tarif du poids constaté ; le total remplace l'ancienne part ramassage.
    shipment.pickupPrice = after;
    shipment.pickupCurrency = shipment.pickupCurrency ?? verifiedQuote.data.currency;
    shipment.pickupPriceAdjustment = adjustment;
    shipment.totalPrice = Math.round((Number(shipment.totalPrice ?? 0) - oldStored + after) * 100) / 100;

    // Réconciliation si le ramassage était déjà payé
    if (shipment.pickupPaymentStatus === ShipmentPickupPaymentStatus.PAID) {
      if (adjustment > 0) {
        shipment.pickupSurchargeDue = adjustment; // complément à encaisser
        shipment.pickupRefundDue = null;
      } else if (adjustment < 0) {
        shipment.pickupRefundDue = Math.abs(adjustment); // trop-perçu à rembourser (admin)
        shipment.pickupSurchargeDue = null;
      }
    }
    // Si PENDING : le client paiera simplement le nouveau pickupPrice.

    const saved = await this.shipmentRepo.save(shipment);

    // Notifier le client du changement de tarif (best-effort)
    if (shipment.userId) {
      try {
        const body =
          adjustment > 0
            ? `Poids constaté ${vWeight} kg : frais de ramassage ajusté à ${after} ${shipment.pickupCurrency || ''} (+${adjustment}).`
            : `Poids constaté ${vWeight} kg : frais de ramassage ajusté à ${after} ${shipment.pickupCurrency || ''} (${adjustment}).`;
        await this.notificationsService.sendAndSaveNotification(
          shipment.userId,
          'Frais de ramassage ajusté',
          body,
          NotificationType.SHIPMENT_TRACKING,
          { entity: 'SHIPMENT', entityId: shipment.id, shipmentId: shipment.id, action: 'PICKUP_WEIGHT_VERIFIED' },
        );
      } catch (e: any) {
        console.warn(`Notif client poids (${shipment.trackingNumber}) : ${e?.message}`);
      }
    }

    return { message: 'Poids constaté : frais de ramassage recalculé.', data: saved };
  }

  async createByAdmin(
    dto: CreateShipmentAdminDto,
    file: Express.Multer.File | undefined,
    currentUser: UserEntity,
    lang: string = 'fr',
  ): Promise<{ message: string; data: Shipment }> {
    const {
      userId,
      clientName,
      clientPhone,
      pickupEnabled = false,
      shippingEnabled = false,
      deliveryEnabled = false,
      pickupTransportTypeId,
      status = ShipmentStatus.AT_ORIGIN_AGENCY,
      pickupFrom,
      pickupTo,
      pickupContactName,
      pickupContactPhone,
      shippingFrom,
      shippingTo,
      deliveryAddressId,
      paymentMethod,
      whatsapp_number,
      description,
      external_quantity,
      weight,
      length,
      dimensions,
      internal_quantity,
      value,
      fragile,
      pickupPrice,
      shippingPrice,
      deliveryPrice,
      totalPrice,
      currency,
      pickupCompanyId,
      shippingCompanyId,
      deliveryCompanyId,
      supplierPhone,
      isPaid = false,
      supplierName,
    } = dto;

    if (!currentUser.activeCompanyId) {
      throw new BadRequestException(
        await this.i18n.translate('shipment.error.no_active_company', lang),
      );
    }

    if (!clientName || clientName.trim() === '') {
      throw new BadRequestException(
        await this.i18n.translate('shipment.error.client_name_required', lang),
      );
    }

    if (!userId && (!clientPhone || clientPhone.trim() === '')) {
      throw new BadRequestException(
        await this.i18n.translate('shipment.error.client_phone_required', lang),
      );
    }

    const validationErrors = await this.validateShipmentSections(dto, lang);
    if (validationErrors.length > 0) {
      throw new BadRequestException(validationErrors);
    }

    const trackingNumber = TrackingNumberUtil.generate();
    const shipment = new Shipment();
    shipment.trackingNumber = trackingNumber;
    shipment.status = status;
    shipment.pickupEnabled = pickupEnabled;
    shipment.shippingEnabled = shippingEnabled;
    shipment.deliveryEnabled = deliveryEnabled;
    shipment.whatsapp_number = whatsapp_number;
    shipment.paymentMethod = paymentMethod;
    shipment.isPaid = isPaid ?? false;
    shipment.paid = isPaid ?? false;
    // ✅ Qui a créé le shipment : c'est lui qui encaisse les versements partiels
    (shipment as any).createdById = currentUser.id;
    (shipment as any).paymentStatus = isPaid ? 'PAID' : 'UNPAID';

    // ============================================================
    // ÉTAPE 1 : CLIENT via clientPhone
    // - Chercher par phone dans `user`
    // - Si trouvé : récupérer ses infos (nom, email...)
    // - Si non trouvé : créer
    // ============================================================
    let clientUser: UserEntity | null = null;

    if (clientPhone && clientPhone.trim() !== '') {
      try {
        const normalizedClientPhone = clientPhone.trim();
        const isValidPhone = /^\+?[0-9\s\-()]{7,20}$/.test(normalizedClientPhone);

        if (!isValidPhone) {
          console.log(`[Shipment] Format clientPhone invalide: ${normalizedClientPhone} -> ignoré`);
        } else {
          // 1a. Chercher par phone (peu importe le rôle)
          clientUser = await this.userRepo.findOne({
            where: { phone: normalizedClientPhone },
          });

          if (clientUser) {
            // 1b. Client trouvé -> récupérer ses infos
            console.log(`[Shipment] Client existant trouvé: ${clientUser.id} (${clientUser.fullName})`);
            console.log(`   - Email: ${clientUser.email || 'N/A'}`);
            console.log(`   - Phone: ${clientUser.phone}`);

            // Mettre à jour le nom du client avec celui de la commande
            // (le formulaire peut avoir fourni un nom plus récent)
            if (clientName && clientName.trim() !== '') {
              shipment.clientName = clientName.trim();
            } else {
              shipment.clientName = clientUser.fullName;
            }
          } else {
            // 1c. Client non trouvé -> créer
            console.log(`[Shipment] Aucun client avec ${normalizedClientPhone} -> création`);

            const defaultClientPassword = await bcrypt.hash(
              process.env.DEFAULT_CLIENT_PASSWORD || 'FavorHelp2024!',
              10,
            );

            const newClient = this.userRepo.create({
              fullName: clientName || `Client ${normalizedClientPhone.slice(-4)}`,
              phone: normalizedClientPhone,
              password: defaultClientPassword,
              role: UserRole.CUSTOMER,
              isActive: true,
              provider: 'auto-created',
              country: currentUser.country || 'CD',
              city: currentUser.city || 'Goma',
            });

            clientUser = await this.userRepo.save(newClient);
            console.log(`[Shipment] Nouveau client créé: ${clientUser.id} (${clientUser.fullName})`);

            shipment.clientName = clientUser.fullName;
            try {
              const smsMessage = await this.i18n.translate('shipment.sms.account_created', lang, {
                phone: normalizedClientPhone,
                password: defaultClientPassword,
              });

              await this.pushNotificationHelper.sendAll({
                userId: clientUser.id,
                phoneNumber: normalizedClientPhone,
                smsBody: smsMessage,
                smsCategory: SmsCategory.SHIPMENT,
                smsReferenceId: clientUser.id,
                smsReferenceType: 'USER_AUTO_CREATED',
              });
              console.log(`[Shipment] SMS identifiants CLIENT envoyé à ${normalizedClientPhone}`);
            } catch (smsError: any) {
              console.error(`[Shipment] Erreur envoi SMS identifiants CLIENT:`, smsError.message);
              // Ne pas bloquer le flux
            }
          }

          // 1d. Récupérer ou créer le loyalty code
          let clientLoyalty = await this.userLoyaltyRepo.findOne({
            where: { userId: clientUser.id, isActive: true },
          });

          if (!clientLoyalty) {
            clientLoyalty = await this.getOrCreateLoyaltyAccount(clientUser.id);
          }

          if (clientLoyalty?.loyaltyCode) {
            shipment.loyaltyCode = clientLoyalty.loyaltyCode;
            console.log(`[Shipment] loyaltyCode (client): ${clientLoyalty.loyaltyCode}`);
          }

          shipment.userId = clientUser.id;
        }
      } catch (error: any) {
        console.error(`[Shipment] Erreur client:`, {
          message: error.message,
          code: error.code,
          detail: error.detail,
        });
      }
    }

    // Fallback : si clientPhone non fourni mais userId oui
    if (!clientUser && userId) {
      try {
        clientUser = await this.userRepo.findOne({ where: { id: userId } });

        if (clientUser) {
          console.log(`[Shipment] Client trouvé via userId: ${clientUser.id} (${clientUser.fullName})`);

          let clientLoyalty = await this.userLoyaltyRepo.findOne({
            where: { userId: clientUser.id, isActive: true },
          });

          if (!clientLoyalty) {
            clientLoyalty = await this.getOrCreateLoyaltyAccount(clientUser.id);
          }

          if (clientLoyalty?.loyaltyCode) {
            shipment.loyaltyCode = clientLoyalty.loyaltyCode;
          }

          shipment.userId = clientUser.id;
          shipment.clientName = clientUser.fullName;
        }
      } catch (error: any) {
        console.error(`[Shipment] Erreur loyalty via userId:`, error.message);
      }
    }

    // ============================================================
    // ÉTAPE 2 : FOURNISSEUR via supplierPhone
    // - Chercher par phone dans `user`
    // - Si trouvé : récupérer ses infos
    // - Si non trouvé : créer
    // INDÉPENDANT DU CLIENT
    // ============================================================
    if (supplierPhone && supplierPhone.trim() !== '') {
      try {
        const normalizedPhone = supplierPhone.trim();

        // 2a. Chercher par phone dans user (peu importe le rôle)
        let fournisseurUser = await this.userRepo.findOne({
          where: { phone: normalizedPhone },
        });

        if (fournisseurUser) {
          // 2b. Fournisseur trouvé -> récupérer ses infos
          console.log(`[Shipment] Fournisseur existant trouvé: ${fournisseurUser.id} (${fournisseurUser.fullName})`);
          console.log(`   - Email: ${fournisseurUser.email || 'N/A'}`);
          console.log(`   - Phone: ${fournisseurUser.phone}`);
        } else {
          // 2c. Fournisseur non trouvé -> créer
          console.log(`[Shipment] Aucun fournisseur avec ${normalizedPhone} -> création`);

          const finalFournisseurName =
            supplierName && supplierName.trim() !== ''
              ? supplierName.trim()
              : `Fournisseur ${normalizedPhone.slice(-4)}`;

          const defaultPassword = await bcrypt.hash(
            process.env.DEFAULT_SUPPLIER_PASSWORD || 'FavorHelp2024!',
            10,
          );

          const newFournisseur = this.userRepo.create({
            fullName: finalFournisseurName,
            phone: normalizedPhone,
            password: defaultPassword,
            role: UserRole.CUSTOMER,
            isActive: true,
            provider: 'auto-created',
            country: currentUser.country || 'CD',
            city: currentUser.city || 'Goma',
          });

          fournisseurUser = await this.userRepo.save(newFournisseur);
          console.log(`[Shipment] Nouveau fournisseur créé: ${fournisseurUser.id} (${fournisseurUser.fullName})`);
          try {
            const smsMessage = await this.i18n.translate('shipment.sms.account_created', lang, {
              phone: normalizedPhone,
              password: defaultPassword,
            });

            await this.pushNotificationHelper.sendAll({
              userId: fournisseurUser.id,
              phoneNumber: normalizedPhone,
              smsBody: smsMessage,
              smsCategory: SmsCategory.SHIPMENT,
              smsReferenceId: fournisseurUser.id,
              smsReferenceType: 'FOURNISSEUR_AUTO_CREATED',
            });
            console.log(`[Shipment] SMS identifiants FOURNISSEUR envoyé à ${normalizedPhone}`);
          } catch (smsError: any) {
            console.error(`[Shipment] Erreur envoi SMS identifiants FOURNISSEUR:`, smsError.message);
            // Ne pas bloquer le flux
          }
        }

        // 2d. Assigner les infos récupérées ou créées
        shipment.fournisseurId = fournisseurUser.id;
        shipment.fournisseurName = fournisseurUser.fullName;
        shipment.fournisseurPhone = normalizedPhone;

        // 2e. Récupérer ou créer le loyalty code
        let fournisseurLoyalty = await this.userLoyaltyRepo.findOne({
          where: { userId: fournisseurUser.id, isActive: true },
        });

        if (!fournisseurLoyalty) {
          fournisseurLoyalty = await this.getOrCreateLoyaltyAccount(fournisseurUser.id);
        }

        if (fournisseurLoyalty?.loyaltyCode) {
          shipment.loyaltyCodeFournisseur = fournisseurLoyalty.loyaltyCode;
          console.log(`[Shipment] loyaltyCodeFournisseur: ${fournisseurLoyalty.loyaltyCode}`);
        }
      } catch (error: any) {
        console.error(`[Shipment] Erreur fournisseur:`, {
          message: error.message,
          code: error.code,
          detail: error.detail,
        });
        shipment.fournisseurPhone = supplierPhone.trim();
      }
    }

    if (pickupEnabled) {
      shipment.pickupCompanyId = pickupCompanyId && pickupCompanyId.trim() !== '' ? pickupCompanyId : currentUser.activeCompanyId;
    }
    if (shippingEnabled) {
      shipment.shippingCompanyId = shippingCompanyId && shippingCompanyId.trim() !== '' ? shippingCompanyId : currentUser.activeCompanyId;
    }
    if (deliveryEnabled) {
      shipment.deliveryCompanyId = deliveryCompanyId && deliveryCompanyId.trim() !== '' ? deliveryCompanyId : currentUser.activeCompanyId;
    }

    if (file) {
      const uploadedFile = await this.filesService.uploadFile(file, 'shipment', 'product');
      shipment.image = uploadedFile.data;
    }

    let targetUser: UserEntity | null = clientUser;

    if (!targetUser && userId) {
      targetUser = await this.userRepo.findOne({ where: { id: userId } });
      if (!targetUser) {
        throw new NotFoundException(
          await this.i18n.translate('shipment.error.user_not_found', lang, { id: userId }),
        );
      }
      shipment.userId = targetUser.id;
    } else if (!targetUser && clientPhone) {
      const foundUser = await this.userRepo.findOne({ where: { phone: clientPhone } });
      if (foundUser) {
        targetUser = foundUser;
        shipment.userId = targetUser.id;
      }
    } else if (targetUser) {
      shipment.userId = targetUser.id;
    }

    // Remplir clientName / clientPhone
    if (!shipment.clientName) {
      shipment.clientName = clientName || clientUser?.fullName;
    }
    shipment.clientPhone = clientPhone || undefined;

    if (pickupEnabled) {
      if (pickupFrom) shipment.pickupFrom = pickupFrom;
      if (pickupTo) shipment.pickupTo = pickupTo;
      if (pickupContactName) shipment.pickupContactName = pickupContactName;
      if (pickupContactPhone) shipment.pickupContactPhone = pickupContactPhone;
      if (status) shipment.status = ShipmentStatus.AT_ORIGIN_AGENCY;
      if (pickupTransportTypeId) {
        const pickupTransport = await this.transportRepo.findOne({
          where: { id: pickupTransportTypeId },
        });
        if (!pickupTransport) {
          throw new NotFoundException(
            await this.i18n.translate('shipment.error.transport_not_found', lang, { id: pickupTransportTypeId }),
          );
        }
        shipment.pickupTransportType = pickupTransport;
        shipment.pickupTransportTypeId = pickupTransportTypeId;
      }
    }
    if (shippingEnabled) {
      if (shippingFrom) shipment.shippingFrom = shippingFrom;
      if (shippingTo) shipment.shippingTo = shippingTo;
      if (status) shipment.status = ShipmentStatus.AT_ORIGIN_AGENCY;
    }
    if (deliveryEnabled && deliveryAddressId) {
      shipment.deliveryAddressId = deliveryAddressId;
    }

    if (pickupPrice !== undefined) shipment.pickupPrice = pickupPrice;
    if (shippingPrice !== undefined) shipment.shippingPrice = shippingPrice;
    if (deliveryPrice !== undefined) shipment.deliveryPrice = deliveryPrice;
    shipment.totalPrice = totalPrice ?? (pickupPrice ?? 0) + (shippingPrice ?? 0) + (deliveryPrice ?? 0);
    // ✅ Devise des prix (USD par défaut)
    shipment.currency = resolveShipmentCurrency(currency, null, await this.i18n.translate('shipment.error.invalid_currency', lang, { currency: String(currency ?? '') }));

    const savedShipment = await this.shipmentRepo.save(shipment);

    // ✅ Créé « payé » : un versement MANUEL du prix d'expédition est enregistré (branche active de l'admin)
    if (savedShipment.isPaid) await this.recordAutoPaidVersement(savedShipment.id, currentUser, 'CREATION');

    if (!description || external_quantity === undefined) {
      throw new BadRequestException(
        await this.i18n.translate('shipment.error.package_fields_required', lang),
      );
    }
    const packageEntity = this.packageRepo.create({
      description,
      external_quantity,
      weight,
      length,
      dimensions,
      internal_quantity,
      value,
      fragile: fragile ?? false,
      shipment: { id: savedShipment.id } as any,
    });
    await this.packageRepo.save(packageEntity);

    // ============================================================
    // TARIFICATION PRO :
    //   - EXPÉDITRICE = l'entreprise qui CRÉE le colis (currentUser.activeCompanyId)
    //   - DESTINATAIRE = l'entreprise précisée à la création (destinataireCompanyId, sinon deliveryCompanyId)
    //   Les DEUX facturent leurs frais :
    //     clientTotal   = clientPrice(expéditrice)   + clientPrice(destinataire)
    //     supplierTotal = supplierPrice(expéditrice) + supplierPrice(destinataire)
    //   Aucune valeur en dur. Instantané figé dans pricingBreakdown (historique).
    // ============================================================
    const expediteurCompanyId = currentUser.activeCompanyId || shipment.shippingCompanyId || null;
    const destinataireIdRaw = String(
      (dto as any).destinataireCompanyId || deliveryCompanyId || '',
    ).trim();
    // On n'additionne la destinataire que si elle est bien précisée ET différente de l'expéditrice
    const destinataireCompanyId =
      destinataireIdRaw && destinataireIdRaw !== expediteurCompanyId ? destinataireIdRaw : null;

    const [expSettings, destSettings] = await Promise.all([
      expediteurCompanyId
        ? this.companySettingsRepo.findOne({ where: { companyId: expediteurCompanyId } })
        : Promise.resolve(null),
      destinataireCompanyId
        ? this.companySettingsRepo.findOne({ where: { companyId: destinataireCompanyId } })
        : Promise.resolve(null),
    ]);

    // ✅ supplierPrice / clientPrice sont des POURCENTAGES, appliqués au FRAIS D'EXPÉDITION (shippingPrice).
    //    On additionne les deux pourcentages (expéditrice + destinataire) puis on applique à la base.
    const baseExpedition = Number(shipment.shippingPrice ?? 0); // base = frais d'expédition
    const clientPctExp = Number(expSettings?.clientPrice ?? 0);
    const clientPctDest = Number(destSettings?.clientPrice ?? 0);
    const supplierPctExp = Number(expSettings?.supplierPrice ?? 0);
    const supplierPctDest = Number(destSettings?.supplierPrice ?? 0);

    const clientPctTotal = clientPctExp + clientPctDest;
    const supplierPctTotal = supplierPctExp + supplierPctDest;

    const clientTotal = Number(((baseExpedition * clientPctTotal) / 100).toFixed(2));
    const supplierTotal = Number(((baseExpedition * supplierPctTotal) / 100).toFixed(2));

    shipment.clientTotal = clientTotal;
    shipment.supplierTotal = supplierTotal;
    shipment.pricingBreakdown = {
      expediteurCompanyId,
      destinataireCompanyId,
      currency: shipment.currency || 'USD',
      baseExpedition, // frais d'expédition servant de base
      client: {
        pctExpediteur: clientPctExp,
        pctDestinataire: clientPctDest,
        pctTotal: clientPctTotal,
        total: clientTotal,
      },
      fournisseur: {
        pctExpediteur: supplierPctExp,
        pctDestinataire: supplierPctDest,
        pctTotal: supplierPctTotal,
        total: supplierTotal,
      },
      computedAt: new Date().toISOString(),
    };
    await this.shipmentRepo.save(shipment);

    console.log('[Tarification] Totaux (% sur frais d\'expédition):', {
      expediteurCompanyId, destinataireCompanyId, baseExpedition,
      clientPctTotal, supplierPctTotal, clientTotal, supplierTotal,
    });

    // ============================================================
    // PAIEMENT FIDÉLITÉ À LA CRÉATION ADMIN (client ET fournisseur), payé ou non
    //   Base client   = clientTotal ; base fournisseur = supplierTotal (séparément)
    // ============================================================
    const amountForLoyalty = shipment.totalPrice || 0;

    if (amountForLoyalty > 0 || clientTotal > 0 || supplierTotal > 0) {
      try {
        console.log(`[Shipment] Paiement fidélité déclenché (montant: ${amountForLoyalty}, isPaid: ${isPaid})`);

        shipment.pin = GeneratePin.generate();
        shipment.collectedAt = new Date();
        await this.shipmentRepo.save(shipment);

        // ✅ Fidélité = clientTotal (client) et supplierTotal (fournisseur), SANS loyaltyFeeFixed.
        const loyaltyFeeClient = Number(Number(clientTotal).toFixed(2));
        const loyaltyFeeFournisseur = Number(Number(supplierTotal).toFixed(2));

        console.log(`[Fidelity] Répartition (= clientTotal / supplierTotal):`, {
          clientTotal,
          supplierTotal,
          loyaltyFeeClient,
          loyaltyFeeFournisseur,
        });

        // ============================================================
        // Paiement au CLIENT — à la création admin, qu'il soit payé ou non
        // ============================================================
        if (shipment.loyaltyCode && loyaltyFeeClient > 0) {
          const userLoyalty = await this.userLoyaltyRepo.findOne({
            where: { loyaltyCode: shipment.loyaltyCode, isActive: true },
            relations: ['user'],
          });

          if (userLoyalty?.user?.userIdFpay) {
            try {
              const fpayResponse = await this.fpayService.makeSendFidelite(
                {
                  userId: userLoyalty.user.userIdFpay,
                  amount: loyaltyFeeClient,
                  description: `Frais de fidélité pour le colis ${shipment.trackingNumber}`,
                  currency: shipment.currency || 'USD',
                  countryCode: 'CD',
                },
                currentUser,
              );

              if (fpayResponse?.data?.transaction?.status === 'SUCCESS') {
                const loyaltyHistory = this.loyaltyHistoryRepo.create({
                  userId: userLoyalty.user.id,
                  loyaltyId: userLoyalty.id,
                  transactionType: LoyaltyTransactionType.EARN,
                  sourceType: LoyaltySourceType.SHIPMENT,
                  sourceId: shipment.id,
                  description: `Frais de fidélité pour l'expédition ${shipment.trackingNumber}`,
                });
                await this.loyaltyHistoryRepo.save(loyaltyHistory);

                userLoyalty.pointsBalance += Math.round(loyaltyFeeClient * 100);
                userLoyalty.pointsTotalEarned += Math.round(loyaltyFeeClient * 100);
                await this.userLoyaltyRepo.save(userLoyalty);

                console.log(`[Fidelity] ${loyaltyFeeClient} USD envoyé au CLIENT`);
              }
            } catch (err: any) {
              console.error(`[Fidelity] Erreur paiement client:`, err.message);
            }
          } else {
            console.log(`[Fidelity] Client sans compte F-Pay lié -> fidélité non versée`);
          }
        }

        // ============================================================
        // Paiement au FOURNISSEUR — dès qu'il est présent (peu importe isPaid)
        // ============================================================
        if (shipment.loyaltyCodeFournisseur && loyaltyFeeFournisseur > 0) {
          const fournisseurLoyalty = await this.userLoyaltyRepo.findOne({
            where: { loyaltyCode: shipment.loyaltyCodeFournisseur, isActive: true },
            relations: ['user'],
          });

          if (fournisseurLoyalty?.user?.userIdFpay) {
            try {
              const fpayResponse = await this.fpayService.makeSendFidelite(
                {
                  userId: fournisseurLoyalty.user.userIdFpay,
                  amount: loyaltyFeeFournisseur,
                  description: `Frais de fidélité fournisseur pour le colis ${shipment.trackingNumber}`,
                  currency: shipment.currency || 'USD',
                  countryCode: 'CD',
                },
                currentUser,
              );

              if (fpayResponse?.data?.transaction?.status === 'SUCCESS') {
                const loyaltyHistory = this.loyaltyHistoryRepo.create({
                  userId: fournisseurLoyalty.user.id,
                  loyaltyId: fournisseurLoyalty.id,
                  transactionType: LoyaltyTransactionType.EARN,
                  sourceType: LoyaltySourceType.SHIPMENT,
                  sourceId: shipment.id,
                  description: `Frais de fidélité fournisseur pour l'expédition ${shipment.trackingNumber}`,
                });
                await this.loyaltyHistoryRepo.save(loyaltyHistory);

                fournisseurLoyalty.pointsBalance += Math.round(loyaltyFeeFournisseur * 100);
                fournisseurLoyalty.pointsTotalEarned += Math.round(loyaltyFeeFournisseur * 100);
                await this.userLoyaltyRepo.save(fournisseurLoyalty);

                console.log(`[Fidelity] ${loyaltyFeeFournisseur} USD envoyé au FOURNISSEUR`);
              }
            } catch (err: any) {
              console.error(`[Fidelity] Erreur paiement fournisseur:`, err.message);
            }
          }
        } else {
          console.log(`[Fidelity] Pas de fournisseur -> pas de paiement fournisseur`);
        }

        await this.operation.save({
          debit: amountForLoyalty,
          credit: 0,
          shipmentId: shipment.id,
          designation: await this.i18n.translate('shipment.operation.admin_payment_designation', lang, {
            trackingNumber: shipment.trackingNumber,
          }),
          status: OperationStatus.ACCEPTED,
          userId: currentUser.id,
          paymentMethod: PaymentMethod.CASH,
          provider: 'ADMIN_AUTO_PAID',
          reference: this.generateOperationReference(),
        });

        console.log(`[Fidelity] Paiement fidélité complet pour ${shipment.trackingNumber}`);
      } catch (err: any) {
        console.error(`[Fidelity] Erreur globale paiement fidélité:`, err.message);
      }
    } else {
      console.log(`[Fidelity] Montant = 0 -> aucun frais de fidélité pour ${shipment.trackingNumber}`);
    }

    const relations = [
      'package',
      'pickupTransportType',
      'user',
      'fournisseur',
      'trackings',
      'ltaShipments',
      'deliveryAddress',
      'pickupCompany',
      'shippingCompany',
      'deliveryCompany',
    ];
    const shipmentWithRelations = await this.shipmentRepo.findOneOrFail({
      where: { id: savedShipment.id },
      relations,
    });

    // ============================================================
    // NOTIFICATIONS - Basé sur le client RÉEL (récupéré ou créé)
    // ============================================================

    // LOGS DE DEBUG POUR L'EMAIL
    console.log(`\n============================================`);
    console.log(`[DEBUG] ÉTAT AVANT NOTIFICATIONS`);
    console.log(`============================================`);
    console.log(`[DEBUG] clientUser:`, {
      id: clientUser?.id,
      fullName: clientUser?.fullName,
      email: clientUser?.email,
      phone: clientUser?.phone,
      hasEmail: !!(clientUser?.email && clientUser.email.trim() !== ''),
    });
    console.log(`[DEBUG] targetUser:`, {
      id: targetUser?.id,
      fullName: targetUser?.fullName,
      email: targetUser?.email,
      phone: targetUser?.phone,
      hasEmail: !!(targetUser?.email && targetUser.email.trim() !== ''),
    });
    console.log(`============================================\n`);

    if (clientUser) {
      // Passer clientUser (qui contient email à jour)
      console.log(`[DEBUG] Appel processShipmentNotifications avec clientUser:`);
      console.log(`   - ID: ${clientUser.id}`);
      console.log(`   - Nom: ${clientUser.fullName}`);
      console.log(`   - Email: ${clientUser.email || 'N/A'}`);
      console.log(`   - Phone: ${clientUser.phone || 'N/A'}`);

      this.processShipmentNotifications(shipmentWithRelations, packageEntity, clientUser, lang).catch((err) =>
        console.error('Erreur notifications colis:', err),
      );
    } else if (clientPhone) {
      console.log(`[DEBUG] Pas de clientUser -> envoi SMS anonyme à ${clientPhone}`);
      const finalTrackingNumber = shipmentWithRelations.trackingNumber || trackingNumber;
      const smsMessage = await this.i18n.translate('shipment.sms.created_anonymous', lang, {
        trackingNumber: finalTrackingNumber,
      });

      await this.pushNotificationHelper.sendAll({
        phoneNumber: clientPhone,
        smsBody: smsMessage,
        smsCategory: SmsCategory.SHIPMENT,
        smsReferenceId: shipmentWithRelations.id,
        smsReferenceType: 'SHIPMENT_ANONYMOUS',
      }).catch((err) => console.error('Erreur envoi SMS anonyme:', err));
    }

    // ✅ Ramassage (création ADMIN) : prévenir / appeler les livreurs de la VILLE de ramassage,
    //    exactement comme à la création côté client.
    if (pickupEnabled && savedShipment.pickupCityId) {
      void this.branchDeliveryService.notifyNewPickup(
        { id: savedShipment.id, trackingNumber: savedShipment.trackingNumber, userId: savedShipment.userId },
        [savedShipment.pickupCityId],
        null,
        lang,
      );
    }

    return {
      message: await this.i18n.translate('shipment.create_admin_success', lang),
      data: shipmentWithRelations,
    };
  }

  async updateByAdmin(
    id: string,
    dto: UpdateShipmentAdminDto,
    file: Express.Multer.File | undefined,
    currentUser: UserEntity,
    lang: string = 'fr',
  ): Promise<{ message: string; data: Shipment }> {
    const shipment = await this.shipmentRepo.findOne({
      where: { id },
      relations: [
        'package',
        'pickupTransportType',
        'user',
        'fournisseur',
        'trackings',
        'ltaShipments',
        'pickupCompany',
        'shippingCompany',
        'deliveryCompany',
      ],
    });
    if (!shipment) throw new NotFoundException(await this.i18n.translate('shipment.error.not_found', lang, { id }));

    // ============================================================
    // ✅ CAPTURER L'ÉTAT AVANT MODIFICATION
    // ============================================================
    const previousState = {
      userId: shipment.userId,
      clientPhone: shipment.clientPhone || null,
      fournisseurId: shipment.fournisseurId,
      fournisseurPhone: shipment.fournisseurPhone || null,
      isPaid: shipment.isPaid,
      paid: shipment.isPaid,
    };

    console.log(`ðŸ” [Shipment] État AVANT modification:`, previousState);

    // ============================================================
    // 🔹 USER / CLIENT (via userId direct)
    // ============================================================
    // âœ… CORRECTION : appliquer clientName / clientPhone TOUJOURS
    //    avant la logique userId, pour ne pas les effacer
    if (dto.clientName !== undefined) {
      shipment.clientName = dto.clientName;
    }
    if (dto.clientPhone !== undefined) {
      shipment.clientPhone = dto.clientPhone;
    }

    if (dto.userId) {
      const user = await this.userRepo.findOneBy({ id: dto.userId });
      if (!user) throw new NotFoundException(await this.i18n.translate('shipment.error.user_not_found', lang, { id: dto.userId }));
      shipment.userId = user.id;

      // âš ï¸ On n'efface plus automatiquement clientName/clientPhone.
      //    Si tu veux effacer, il faut le faire explicitement côté DTO.
      // shipment.clientName = undefined;
      // shipment.clientPhone = undefined;
    }

    // ============================================================
    // 🔹 DÉTECTION DU CHANGEMENT CLIENT
    //    âœ… Payer UNIQUEMENT si : ancien VIDE â†’ nouveau REMPLI
    //    âŒ Ne PAS payer si : remplacé / retiré / inchangé
    // ============================================================
    let clientShouldBePaid = false;

    const oldClientPhone = (previousState.clientPhone || '').trim();
    const newClientPhone = (dto.clientPhone || shipment.clientPhone || '').trim();

    const clientWasEmpty = oldClientPhone === '';
    const clientIsNowFilled = newClientPhone !== '';

    if (clientWasEmpty && clientIsNowFilled) {
      clientShouldBePaid = true;
      console.log(`✅ [Shipment] Client AJOUTÉ (vide → "${newClientPhone}") → PAIEMENT fidélité autorisé`);
    } else if (!clientWasEmpty && !clientIsNowFilled) {
      console.log(`âš ï¸ [Shipment] Client RETIRÉ ("${oldClientPhone}" → vide) → PAS de paiement`);
    } else if (!clientWasEmpty && clientIsNowFilled && oldClientPhone !== newClientPhone) {
      console.log(`🔄 [Shipment] Client REMPLACÉ ("${oldClientPhone}" → "${newClientPhone}") → PAS de paiement`);
    } else if (oldClientPhone === newClientPhone && newClientPhone !== '') {
      console.log(`â­ï¸ [Shipment] Client INCHANGÉ ("${newClientPhone}") → PAS de paiement`);
    }

    // ============================================================
    // 🔹 TRAITEMENT DU CLIENT (find ou create)
    //     Création auto si inexistant
    // ============================================================
    let clientUser: UserEntity | null = null;

    if (newClientPhone !== '') {
      try {
        const isValidPhone = /^\+?[0-9\s\-()]{7,20}$/.test(newClientPhone);

        if (!isValidPhone) {
          console.log(`âš ï¸ [Shipment] Format clientPhone invalide: ${newClientPhone} → ignoré`);
        } else {
          // ✅ Chercher dans user (peu importe le rôle)
          clientUser = await this.userRepo.findOne({
            where: { phone: newClientPhone },
          });

          if (clientUser) {
            // ✅ User EXISTE → récupérer ses infos
            console.log(`â„¹ï¸ [Shipment] Client existant trouvé: ${clientUser.id} (${clientUser.fullName})`);
            console.log(`   - Email: ${clientUser.email || 'N/A'}`);
            console.log(`   - Phone: ${clientUser.phone}`);
          } else {
            // ✅ User N'EXISTE PAS → créer
            console.log(`âš ï¸ [Shipment] Aucun client avec ${newClientPhone} → création user`);

            const defaultClientPassword = await bcrypt.hash(
              process.env.DEFAULT_CLIENT_PASSWORD || 'FavorHelp2024!',
              10,
            );

            const newClient = this.userRepo.create({
              fullName: dto.clientName || `Client ${newClientPhone.slice(-4)}`,
              phone: newClientPhone,
              password: defaultClientPassword,
              role: UserRole.CUSTOMER,
              isActive: true,
              provider: 'auto-created',
              country: shipment.user?.country || 'CD',
              city: shipment.user?.city || 'Goma',
            });

            console.log('ðŸ” [Shipment] Tentative création client avec:', {
              fullName: newClient.fullName,
              phone: newClient.phone,
              role: newClient.role,
              provider: newClient.provider,
              country: newClient.country,
              city: newClient.city,
            });

            clientUser = await this.userRepo.save(newClient);
            console.log(`✅ [Shipment] Nouveau client créé: ${clientUser.id} (${clientUser.fullName})`);
          }

          // ✅ Récupérer OU créer loyalty
          let clientLoyalty = await this.userLoyaltyRepo.findOne({
            where: { userId: clientUser.id, isActive: true },
          });

          if (!clientLoyalty) {
            clientLoyalty = await this.getOrCreateLoyaltyAccount(clientUser.id);
          }

          if (clientLoyalty?.loyaltyCode) {
            shipment.loyaltyCode = clientLoyalty.loyaltyCode;
            console.log(`âœ… [Shipment] loyaltyCode (client): ${clientLoyalty.loyaltyCode}`);
          }

          // ✅ Assigner le userId si pas déjà défini
          if (!shipment.userId) {
            shipment.userId = clientUser.id;
          }

          // ✅ Mettre à jour clientName si vide
          if (!dto.clientName && clientUser.fullName) {
            shipment.clientName = clientUser.fullName;
          }
        }
      } catch (error: any) {
        console.error(`âŒ [Shipment] Erreur client:`, {
          message: error.message,
          code: error.code,
          detail: error.detail,
        });
      }
    }

    // ============================================================
    // 🔹 FALLBACK : si clientPhone vide mais userId existant
    // ============================================================
    if (!clientUser && (dto.userId || shipment.userId)) {
      try {
        const lookupId = dto.userId || shipment.userId;
        clientUser = await this.userRepo.findOne({ where: { id: lookupId } });

        if (clientUser) {
          console.log(`â„¹ï¸ [Shipment] Client trouvé via userId: ${clientUser.id}`);

          let clientLoyalty = await this.userLoyaltyRepo.findOne({
            where: { userId: clientUser.id, isActive: true },
          });

          if (!clientLoyalty) {
            clientLoyalty = await this.getOrCreateLoyaltyAccount(clientUser.id);
          }

          if (clientLoyalty?.loyaltyCode && dto.loyaltyCode === undefined) {
            shipment.loyaltyCode = clientLoyalty.loyaltyCode;
          }
        }
      } catch (error: any) {
        console.error(`âŒ [Shipment] Erreur récupération client via userId:`, error.message);
      }
    }

    // ============================================================
    // 🔹 DÉTECTION DU CHANGEMENT FOURNISSEUR
    //    âœ… Payer UNIQUEMENT si : ancien VIDE â†’ nouveau REMPLI
    //    âŒ Ne PAS payer si : remplacé / retiré / inchangé
    // ============================================================
    let fournisseurShouldBePaid = false;

    const oldSupplierPhone = (previousState.fournisseurPhone || '').trim();
    const newSupplierPhone = (dto.supplierPhone || '').trim();

    const supplierWasEmpty = oldSupplierPhone === '';
    const supplierIsNowFilled = newSupplierPhone !== '';

    if (supplierWasEmpty && supplierIsNowFilled) {
      fournisseurShouldBePaid = true;
      console.log(`✅ [Shipment] Fournisseur AJOUTÉ (vide → "${newSupplierPhone}") → PAIEMENT fidélité autorisé`);
    } else if (!supplierWasEmpty && !supplierIsNowFilled) {
      console.log(`âš ï¸ [Shipment] Fournisseur RETIRÉ ("${oldSupplierPhone}" → vide) → PAS de paiement`);
    } else if (!supplierWasEmpty && supplierIsNowFilled && oldSupplierPhone !== newSupplierPhone) {
      console.log(`🔄 [Shipment] Fournisseur REMPLACÉ ("${oldSupplierPhone}" → "${newSupplierPhone}") → PAS de paiement`);
    } else if (oldSupplierPhone === newSupplierPhone && newSupplierPhone !== '') {
      console.log(`â­ï¸ [Shipment] Fournisseur INCHANGÉ ("${newSupplierPhone}") → PAS de paiement`);
    }

    // ============================================================
    // 🔹 TRAITEMENT DU FOURNISSEUR (find ou create)
    //     Création auto si inexistant
    //     ✅ INDÉPENDANT DU CLIENT
    // ============================================================
    let fournisseurUser: UserEntity | null = null;

    if (newSupplierPhone !== '') {
      try {
        const isValidPhone = /^\+?[0-9\s\-()]{7,20}$/.test(newSupplierPhone);

        if (!isValidPhone) {
          console.log(`âš ï¸ [Shipment] Format supplierPhone invalide: ${newSupplierPhone} → ignoré`);
          shipment.fournisseurPhone = newSupplierPhone;
        } else {
          // ✅ Cas particulier : même personne que le client
          const isSameAsClient = clientUser?.phone === newSupplierPhone;

          if (isSameAsClient && clientUser) {
            console.log(`âš ï¸ [Shipment] supplierPhone === clientPhone → même personne`);

            fournisseurUser = clientUser;
          } else {
            // ✅ Chercher dans user (peu importe le rôle)
            fournisseurUser = await this.userRepo.findOne({
              where: { phone: newSupplierPhone },
            });

            if (fournisseurUser) {
              // ✅ User EXISTE → récupérer ses infos
              console.log(`â„¹ï¸ [Shipment] Fournisseur existant trouvé: ${fournisseurUser.id} (${fournisseurUser.fullName})`);
              console.log(`   - Email: ${fournisseurUser.email || 'N/A'}`);
              console.log(`   - Phone: ${fournisseurUser.phone}`);
            } else {
              // ✅ User N'EXISTE PAS → créer
              console.log(`âš ï¸ [Shipment] Aucun fournisseur avec ${newSupplierPhone} → création user`);

              const finalFournisseurName =
                dto.supplierName && dto.supplierName.trim() !== ''
                  ? dto.supplierName.trim()
                  : `Fournisseur ${newSupplierPhone.slice(-4)}`;

              const defaultPassword = await bcrypt.hash(
                process.env.DEFAULT_SUPPLIER_PASSWORD || 'FavorHelp2024!',
                10,
              );

              const newFournisseur = this.userRepo.create({
                fullName: finalFournisseurName,
                phone: newSupplierPhone,
                password: defaultPassword,
                role: UserRole.CUSTOMER,
                isActive: true,
                provider: 'auto-created',
                country: shipment.user?.country || 'CD',
                city: shipment.user?.city || 'Goma',
              });

              console.log('ðŸ” [Shipment] Tentative création fournisseur avec:', {
                fullName: newFournisseur.fullName,
                phone: newFournisseur.phone,
                role: newFournisseur.role,
                provider: newFournisseur.provider,
                country: newFournisseur.country,
                city: newFournisseur.city,
              });

              fournisseurUser = await this.userRepo.save(newFournisseur);
              console.log(`✅ [Shipment] Nouveau fournisseur créé: ${fournisseurUser.id} (${fournisseurUser.fullName})`);
            }
          }

          // âœ… Assigner les infos du fournisseur
          shipment.fournisseurId = fournisseurUser.id;
          shipment.fournisseurName = fournisseurUser.fullName;
          shipment.fournisseurPhone = newSupplierPhone;

          // ✅ Récupérer OU créer loyalty
          let fournisseurLoyalty = await this.userLoyaltyRepo.findOne({
            where: { userId: fournisseurUser.id, isActive: true },
          });

          if (!fournisseurLoyalty) {
            fournisseurLoyalty = await this.getOrCreateLoyaltyAccount(fournisseurUser.id);
          }

          if (fournisseurLoyalty?.loyaltyCode && dto.loyaltyCodeFournisseur === undefined) {
            shipment.loyaltyCodeFournisseur = fournisseurLoyalty.loyaltyCode;
            console.log(`âœ… [Shipment] loyaltyCodeFournisseur: ${fournisseurLoyalty.loyaltyCode}`);
          }
        }
      } catch (error: any) {
        console.error(`âŒ [Shipment] Erreur fournisseur:`, {
          message: error.message,
          code: error.code,
          detail: error.detail,
        });
        shipment.fournisseurPhone = newSupplierPhone;
      }
    } else {
      // 🔹 Fallback : si supplierName/Phone envoyés directement (ancien comportement)
      if (dto.supplierName !== undefined) {
        shipment.fournisseurName = dto.supplierName;
      }
      if (dto.supplierPhone !== undefined) {
        shipment.fournisseurPhone = dto.supplierPhone;
      }
    }

    // ============================================================
    // 🔹 COMPANIES
    // ============================================================
    if (dto.pickupCompanyId !== undefined) shipment.pickupCompanyId = dto.pickupCompanyId;
    if (dto.shippingCompanyId !== undefined) shipment.shippingCompanyId = dto.shippingCompanyId;
    if (dto.deliveryCompanyId !== undefined) shipment.deliveryCompanyId = dto.deliveryCompanyId;

    // ============================================================
    // 🔹 STATUS & FLAGS
    // ============================================================
    if (dto.status !== undefined) shipment.status = dto.status;
    if (dto.pickupEnabled !== undefined) shipment.pickupEnabled = dto.pickupEnabled;
    if (dto.shippingEnabled !== undefined) shipment.shippingEnabled = dto.shippingEnabled;
    if (dto.deliveryEnabled !== undefined) shipment.deliveryEnabled = dto.deliveryEnabled;

    // ============================================================
    // 🔹 isPaid / paid
    // ✅ CORRECTION ROBUSTE : normalisation explicite en booléen
    //    (ne dépend pas de la config du ValidationPipe)
    //    Accepte : true/false, 'true'/'false', 1/0, '1'/'0'
    // ============================================================
    const rawPaidValue = dto.isPaid ?? dto.paid;
    let becamePaid = false; // ✅ passé à « payé » par cette modification → versement manuel du reste

    if (rawPaidValue !== undefined) {
      const normalizeBoolean = (v: any): boolean => {
        if (v === true || v === 'true' || v === '1' || v === 1) return true;
        if (v === false || v === 'false' || v === '0' || v === 0) return false;
        throw new BadRequestException(
          `Valeur invalide pour isPaid/paid: ${JSON.stringify(v)}. Attendu: true/false/1/0.`,
        );
      };

      const paidValue: boolean = normalizeBoolean(rawPaidValue);
      becamePaid = paidValue && !(shipment.isPaid || shipment.paid);

      shipment.isPaid = paidValue;
      shipment.paid = paidValue;
      if (paidValue) {
        (shipment as any).paymentStatus = 'PAID';
        (shipment as any).balanceDue = 0;
      } else if (!(Number((shipment as any).amountPaid || 0) > 0)) {
        (shipment as any).paymentStatus = 'UNPAID';
      }
      console.log(`💰 [Shipment] isPaid/paid mis à jour → ${paidValue} (booléen ${typeof paidValue})`);
    }

    // ============================================================
    // 🔹 LOYALTY CODES (override manuel)
    // ============================================================
    if (dto.loyaltyCode !== undefined) {
      shipment.loyaltyCode = dto.loyaltyCode ?? undefined;
    }
    if (dto.loyaltyCodeFournisseur !== undefined) {
      shipment.loyaltyCodeFournisseur = dto.loyaltyCodeFournisseur ?? undefined;
    }

    // ============================================================
    // 🔹 PICKUP
    // ============================================================
    if (shipment.pickupEnabled) {
      if (dto.pickupFrom) shipment.pickupFrom = dto.pickupFrom;
      if (dto.pickupTo) shipment.pickupTo = dto.pickupTo;
      if (dto.pickupContactName) shipment.pickupContactName = dto.pickupContactName;
      if (dto.pickupContactPhone) shipment.pickupContactPhone = dto.pickupContactPhone;
      if (dto.pickupTransportTypeId) {
        const transport = await this.transportRepo.findOne({
          where: { id: dto.pickupTransportTypeId },
        });
        if (!transport) {
          throw new NotFoundException(
            await this.i18n.translate('shipment.error.transport_not_found', lang, { id: dto.pickupTransportTypeId }),
          );
        }
        shipment.pickupTransportType = transport;
      }
    }

    // ============================================================
    // 🔹 SHIPPING
    // ============================================================
    if (shipment.shippingEnabled) {
      if (dto.shippingFrom) shipment.shippingFrom = dto.shippingFrom;
      if (dto.shippingTo) shipment.shippingTo = dto.shippingTo;
    }

    // ============================================================
    // 🔹 DELIVERY
    // ============================================================
    if (shipment.deliveryEnabled && dto.deliveryAddressId) {
      shipment.deliveryAddressId = dto.deliveryAddressId;
    }

    // ============================================================
    // 🔹 PACKAGE
    // ============================================================
    if (shipment.package) {
      Object.assign(shipment.package, {
        description: dto.description ?? shipment.package.description,
        external_quantity: dto.external_quantity ?? shipment.package.external_quantity,
        weight: dto.weight ?? shipment.package.weight,
        length: dto.length ?? shipment.package.length,
        dimensions: dto.dimensions ?? shipment.package.dimensions,
        internal_quantity: dto.internal_quantity ?? shipment.package.internal_quantity,
        value: dto.value ?? shipment.package.value,
        fragile: dto.fragile ?? shipment.package.fragile,
      });
      await this.packageRepo.save(shipment.package);
    }

    // ============================================================
    // 🔹 IMAGE
    // ============================================================
    if (file) {
      if (shipment.image) {
        try {
          const oldFilename = shipment.image.split('/').pop()!;
          await this.filesService.deleteFile('shipment', oldFilename);
        } catch (err) {
          console.warn('Impossible de supprimer l’ancienne image:', err);
        }
      }
      const uploadedFile = await this.filesService.uploadFile(file, 'shipment', 'product');
      shipment.image = uploadedFile.data;
    }

    // ============================================================
    // 🔹 PRICES
    // ============================================================
    if (dto.pickupPrice !== undefined) shipment.pickupPrice = dto.pickupPrice;
    if (dto.shippingPrice !== undefined) shipment.shippingPrice = dto.shippingPrice;
    if (dto.deliveryPrice !== undefined) shipment.deliveryPrice = dto.deliveryPrice;
    shipment.totalPrice = dto.totalPrice ?? (shipment.pickupPrice ?? 0) + (shipment.shippingPrice ?? 0) + (shipment.deliveryPrice ?? 0);
    // ✅ Devise des prix
    if (dto.currency !== undefined) {
      shipment.currency = resolveShipmentCurrency(dto.currency, shipment.currency, await this.i18n.translate('shipment.error.invalid_currency', lang, { currency: String(dto.currency ?? '') }));
    }

    // ============================================================
    // 🔹 WHATSAPP
    // ============================================================
    if (dto.whatsapp_number !== undefined) {
      shipment.whatsapp_number = dto.whatsapp_number;
    }

    // ============================================================
    // 🔹 PAYMENT METHOD
    // ============================================================
    if (dto.paymentMethod !== undefined) {
      shipment.paymentMethod = dto.paymentMethod;
    }

    await this.shipmentRepo.save(shipment);
    if (becamePaid) await this.recordAutoPaidVersement(shipment.id, currentUser, 'MODIFICATION');

    // ============================================================
    // 💰 PAIEMENT FIDÉLITÉ
    // ✅ RÈGLE STRICTE :
    //   - Payer UNIQUEMENT si un client/fournisseur a été AJOUTÉ
    //     (était vide → devient rempli)
    //   - Ne PAS payer si :
    //     · Remplacement (A → B)
    //     · Retrait (A → vide)
    //     · Inchangé (A → A)
    // ============================================================
    const shouldPayClient: boolean = false; // ✅ Fidélité payée UNIQUEMENT à la création (createByAdmin)
    const shouldPayFournisseur: boolean = false; // ✅ Fidélité payée UNIQUEMENT à la création (createByAdmin)

    console.log(`💰 [Fidelity] Analyse finale:`, {
      shouldPayClient,
      shouldPayFournisseur,
      shipmentLoyaltyCode: shipment.loyaltyCode,
      shipmentLoyaltyCodeFournisseur: shipment.loyaltyCodeFournisseur,
    });

    if (!shouldPayClient && !shouldPayFournisseur) {
      console.log(`â­ï¸ [Fidelity] Aucun nouveau client/fournisseur ajouté → AUCUN paiement fidélité`);
    } else {
      console.log(`💰 [Fidelity] Paiement déclenché:`, {
        shouldPayClient,
        shouldPayFournisseur,
      });

      try {
        const amountForLoyalty = shipment.totalPrice || 0;

        if (amountForLoyalty > 0) {
          // ✅ Générer pin et collectedAt
          shipment.pin = GeneratePin.generate();
          shipment.collectedAt = new Date();
          await this.shipmentRepo.save(shipment);

          // ✅ Récupérer le % de frais fidélité via company settings
          let loyaltyFeePercentage = 0;
          let mainCompany: CompanyEntity | null = shipment.shippingCompanyId
            ? await this.companyRepo.findOne({ where: { id: shipment.shippingCompanyId } })
            : null;

          if (!mainCompany && shipment.pickupCompanyId) {
            mainCompany = await this.companyRepo.findOne({ where: { id: shipment.pickupCompanyId } });
          }
          if (!mainCompany && shipment.deliveryCompanyId) {
            mainCompany = await this.companyRepo.findOne({ where: { id: shipment.deliveryCompanyId } });
          }

          if (mainCompany) {
            const companySettings = await this.companySettingsRepo.findOne({
              where: { companyId: mainCompany.id },
            });

            loyaltyFeePercentage = 0; // loyaltyFeeFixed retiré du calcul
            console.log(`[Fidelity] ðŸ” Pourcentage: ${loyaltyFeePercentage}%`);
          } else {
            loyaltyFeePercentage = 5.00;
            console.log(`[Fidelity] âš ï¸ Aucune company → 5% par défaut`);
          }

          // ✅ Fidélité = clientTotal / supplierTotal (sans loyaltyFeeFixed)
          const loyaltyFeeClient = Number(Number(shipment.clientTotal ?? 0).toFixed(2));
          const loyaltyFeeFournisseur = Number(Number(shipment.supplierTotal ?? 0).toFixed(2));

          console.log(`[Fidelity] 💰 Répartition (= clientTotal / supplierTotal):`, {
            loyaltyFeeClient,
            loyaltyFeeFournisseur,
          });

          // ============================================================
          // ✅ Payer le CLIENT UNIQUEMENT si ajouté (vide → rempli)
          // ============================================================
          if (shouldPayClient && shipment.loyaltyCode && loyaltyFeeClient > 0) {
            const userLoyalty = await this.userLoyaltyRepo.findOne({
              where: { loyaltyCode: shipment.loyaltyCode, isActive: true },
              relations: ['user'],
            });

            if (userLoyalty?.user?.userIdFpay) {
              try {
                const fpayResponse = await this.fpayService.makeSendFidelite(
                  {
                    userId: userLoyalty.user.userIdFpay,
                    amount: loyaltyFeeClient,
                    description: `Frais de fidélité pour le colis ${shipment.trackingNumber}`,
                    currency: shipment.currency || 'USD',
                    countryCode: 'CD',
                  },
                  currentUser
                );

                if (fpayResponse?.data?.transaction?.status === 'SUCCESS') {
                  const loyaltyHistory = this.loyaltyHistoryRepo.create({
                    userId: userLoyalty.user.id,
                    loyaltyId: userLoyalty.id,
                    transactionType: LoyaltyTransactionType.EARN,
                    sourceType: LoyaltySourceType.SHIPMENT,
                    sourceId: shipment.id,
                    description: `Frais de fidélité pour l'expédition ${shipment.trackingNumber}`,
                  });
                  await this.loyaltyHistoryRepo.save(loyaltyHistory);

                  userLoyalty.pointsBalance += Math.round(loyaltyFeeClient * 100);
                  userLoyalty.pointsTotalEarned += Math.round(loyaltyFeeClient * 100);
                  await this.userLoyaltyRepo.save(userLoyalty);

                  console.log(`[Fidelity] ✅ ${loyaltyFeeClient} USD envoyé au CLIENT`);
                }
              } catch (err: any) {
                console.error(`[Fidelity] âŒ Erreur paiement client:`, err.message);
              }
            }
          }

          // ============================================================
          // ✅ Payer le FOURNISSEUR UNIQUEMENT si ajouté (vide → rempli)
          // ============================================================
          if (shouldPayFournisseur && shipment.loyaltyCodeFournisseur && loyaltyFeeFournisseur > 0) {
            const fournisseurLoyalty = await this.userLoyaltyRepo.findOne({
              where: { loyaltyCode: shipment.loyaltyCodeFournisseur, isActive: true },
              relations: ['user'],
            });

            if (fournisseurLoyalty?.user?.userIdFpay) {
              try {
                const fpayResponse = await this.fpayService.makeSendFidelite(
                  {
                    userId: fournisseurLoyalty.user.userIdFpay,
                    amount: loyaltyFeeFournisseur,
                    description: `Frais de fidélité fournisseur pour le colis ${shipment.trackingNumber}`,
                    currency: shipment.currency || 'USD',
                    countryCode: 'CD',
                  },
                  currentUser,
                );

                if (fpayResponse?.data?.transaction?.status === 'SUCCESS') {
                  const loyaltyHistory = this.loyaltyHistoryRepo.create({
                    userId: fournisseurLoyalty.user.id,
                    loyaltyId: fournisseurLoyalty.id,
                    transactionType: LoyaltyTransactionType.EARN,
                    sourceType: LoyaltySourceType.SHIPMENT,
                    sourceId: shipment.id,
                    description: `Frais de fidélité fournisseur pour l'expédition ${shipment.trackingNumber}`,
                  });
                  await this.loyaltyHistoryRepo.save(loyaltyHistory);

                  fournisseurLoyalty.pointsBalance += Math.round(loyaltyFeeFournisseur * 100);
                  fournisseurLoyalty.pointsTotalEarned += Math.round(loyaltyFeeFournisseur * 100);
                  await this.userLoyaltyRepo.save(fournisseurLoyalty);

                  console.log(`[Fidelity] ✅ ${loyaltyFeeFournisseur} USD envoyé au FOURNISSEUR`);
                }
              } catch (err: any) {
                console.error(`[Fidelity] âŒ Erreur paiement fournisseur:`, err.message);
              }
            }
          }

          // ✅ Enregistrer l'opération
          await this.operation.save({
            debit: amountForLoyalty,
            credit: 0,
            shipmentId: shipment.id,
            designation: await this.i18n.translate('shipment.operation.admin_payment_designation', lang, {
              trackingNumber: shipment.trackingNumber,
            }),
            status: OperationStatus.ACCEPTED,
            userId: currentUser.id,
            paymentMethod: PaymentMethod.CASH,
            provider: 'ADMIN_AUTO_PAID',
            reference: this.generateOperationReference(),
          });

          console.log(`[Fidelity] ✅ Paiement fidélité complet pour ${shipment.trackingNumber}`);
        } else {
          console.log(`âš ï¸ [Fidelity] Montant total = 0 â†’ pas de paiement`);
        }
      } catch (err: any) {
        console.error(`âŒ [Fidelity] Erreur globale paiement fidélité:`, err.message);
      }
    }

    // ============================================================
    // 🔹 RECHARGER LE SHIPMENT
    // ============================================================
    const updatedShipment = await this.shipmentRepo.findOne({
      where: { id },
      relations: [
        'package',
        'pickupTransportType',
        'user',
        'fournisseur',
        'trackings',
        'ltaShipments',
        'pickupCompany',
        'shippingCompany',
        'deliveryCompany',
      ],
    });
    if (!updatedShipment) {
      throw new NotFoundException(await this.i18n.translate('shipment.error.update_reload_failed', lang));
    }

    return {
      message: await this.i18n.translate('shipment.update_admin_success', lang),
      data: updatedShipment,
    };
  }

  async updateShipmentPrices(
    shipmentId: string,
    priceDto: ShipmentPriceDto,
    lang: string = 'fr',
  ): Promise<{ message: string; data: Shipment }> {
    const shipment = await this.shipmentRepo.findOne({
      where: { id: shipmentId },
      relations: ['user', 'deliveryAddress', 'package', 'ltaShipments'],
    });
    if (!shipment) {
      throw new NotFoundException(await this.i18n.translate('shipment.error.not_found', lang, { id: shipmentId }));
    }

    const wantsToUpdatePrice =
      priceDto.pickupPrice !== undefined ||
      priceDto.shippingPrice !== undefined ||
      priceDto.deliveryPrice !== undefined;
    const enabledCount =
      Number(shipment.pickupEnabled) +
      Number(shipment.shippingEnabled) +
      Number(shipment.deliveryEnabled);
    const canUpdatePrice = enabledCount > 0;
    if (wantsToUpdatePrice && !canUpdatePrice) {
      throw new BadRequestException(
        await this.i18n.translate('shipment.error.cannot_update_price_no_service', lang),
      );
    }

    if (priceDto.pickupPrice !== undefined) shipment.pickupPrice = priceDto.pickupPrice;
    if (priceDto.shippingPrice !== undefined) shipment.shippingPrice = priceDto.shippingPrice;
    if (priceDto.deliveryPrice !== undefined) shipment.deliveryPrice = priceDto.deliveryPrice;

    shipment.totalPrice = (shipment.pickupPrice ?? 0) + (shipment.shippingPrice ?? 0) + (shipment.deliveryPrice ?? 0);
    // ✅ Devise des prix
    if (priceDto.currency !== undefined) {
      shipment.currency = resolveShipmentCurrency(priceDto.currency, shipment.currency, await this.i18n.translate('shipment.error.invalid_currency', lang, { currency: String(priceDto.currency ?? '') }));
    }

    if (shipment.shippingEnabled) {
      shipment.pin = GeneratePin.generate();
      if (shipment.user?.email) {
        const shipmentEmailData = {
          user: shipment.user,
          order: {
            ...shipment,
            currency: shipment.currency || 'USD',
            addressUser: { address: shipment.deliveryAddress?.address || 'Non spécifiée' },
            invoiceNumber: shipment.trackingNumber,
            paymentStatus: shipment.paymentMethod || 'paid',
            pin: shipment.pin,
          },
          clientName: shipment.user?.fullName || 'Client',
          pinCode: shipment.pin,
          trackingNumber: shipment.trackingNumber,
          shipmentReference: shipment.trackingNumber,
          weight: shipment.package?.weight ? `${shipment.package.weight} kg` : 'Non spécifié',
          dimensions: shipment.package?.dimensions || 'Non spécifiées',
          packageType: shipment.package?.description || 'Colis standard',
          totalPrice: formatShipmentAmount(shipment.totalPrice, shipment.currency),
          year: new Date().getFullYear(),
        };
        await this.mailServic.sendShipmentPinEmail(shipment.user.email, shipmentEmailData);
      }
    }

    if (priceDto.status !== undefined) {
      shipment.status = priceDto.status;
    } else if (
      shipment.pickupEnabled &&
      shipment.shippingEnabled &&
      shipment.pickupPrice !== undefined &&
      shipment.shippingPrice === undefined
    ) {
      shipment.status = ShipmentStatus.PENDING;
    } else if (
      priceDto.pickupPrice !== undefined &&
      (shipment.status === ShipmentStatus.PICKUP_ASSIGNED ||
        shipment.status === ShipmentStatus.PICKUP_IN_PROGRESS)
    ) {
      // no change
    } else if (priceDto.pickupPrice !== undefined && shipment.status === ShipmentStatus.PICKUP_COMPLETED) {
      shipment.status = ShipmentStatus.AT_ORIGIN_AGENCY;
    } else if (priceDto.shippingPrice !== undefined) {
      shipment.status = ShipmentStatus.AWAITING_SHIPPING;
    }

    const savedShipment = await this.shipmentRepo.save(shipment);
    return {
      message: await this.i18n.translate('shipment.price_update_success', lang),
      data: savedShipment,
    };
  }

  async findAll(
    currentUser: UserEntity,
    page: number = 1,
    limit: number = 10,
    search?: string,
    type?: string,
    status?: string,
    lang: string = 'fr',
    filterCompanyId?: string,
    invoiceStatus?: string, // ✅ TO_SEND | SENT | PENDING | NOT_SENT | FAILED | SENT_WHATSAPP | SENT_MANUAL
  ): Promise<any> {
    const skip = (page - 1) * limit;
    // ✅ Super admin : voit les shipments de TOUTES les entreprises
    //    (filtre optionnel ?companyId= pour n'en voir qu'une)
    const isSuperAdmin = ['SUPER ADMIN', 'SUPER_ADMIN'].includes(
      String(currentUser.role).toUpperCase(),
    );
    const activeCompanyId = isSuperAdmin
      ? filterCompanyId || null
      : currentUser.activeCompanyId;
    if (!isSuperAdmin && !activeCompanyId) {
      throw new BadRequestException(
        await this.i18n.translate('shipment.error.no_active_company', lang),
      );
    }

    const queryBuilder = this.shipmentRepo
      .createQueryBuilder('shipment')
      .leftJoinAndSelect('shipment.package', 'package')
      .leftJoinAndSelect('shipment.pickupTransportType', 'pickupTransportType')
      .leftJoinAndSelect('shipment.user', 'user')
      .leftJoinAndSelect('shipment.fournisseur', 'fournisseur')
      .leftJoinAndSelect('shipment.trackings', 'trackings')
      .leftJoinAndSelect('shipment.ltaShipments', 'ltaShipments')
      .leftJoinAndSelect('ltaShipments.lta', 'lta')
      .leftJoinAndSelect('lta.tracking', 'ltaTracking')
      .leftJoinAndSelect('shipment.deliveryAddress', 'deliveryAddress')
      .leftJoinAndSelect('shipment.pickupCompany', 'pickupCompany')
      .leftJoinAndSelect('pickupCompany.invoiceConfiguration', 'pickupInvoiceConfig')        // âœ… AJOUT
      .leftJoinAndSelect('shipment.shippingCompany', 'shippingCompany')
      .leftJoinAndSelect('shippingCompany.invoiceConfiguration', 'shippingInvoiceConfig')    // âœ… AJOUT
      .leftJoinAndSelect('shipment.deliveryCompany', 'deliveryCompany')
      .leftJoinAndSelect('deliveryCompany.invoiceConfiguration', 'deliveryInvoiceConfig');  // âœ… AJOUT

    if (activeCompanyId) {
      queryBuilder.andWhere(
        '(shipment.pickupCompanyId = :companyId OR shipment.shippingCompanyId = :companyId OR shipment.deliveryCompanyId = :companyId)',
        { companyId: activeCompanyId },
      );
    }

    if (type && type.trim() !== '') {
      switch (type.toLowerCase()) {
        case 'pickup':
          queryBuilder.andWhere('shipment.pickupEnabled = :pickupEnabled', { pickupEnabled: true });
          break;
        case 'shipping':
          queryBuilder.andWhere('shipment.shippingEnabled = :shippingEnabled', { shippingEnabled: true });
          break;
        case 'delivery':
          queryBuilder.andWhere('shipment.deliveryEnabled = :deliveryEnabled', { deliveryEnabled: true });
          break;
      }
    }
    if (status && status.trim() !== '') {
      switch (status.toUpperCase()) {
        case 'PENDING':
          queryBuilder.andWhere('shipment.status = :pendingStatus', { pendingStatus: ShipmentStatus.PENDING });
          break;
        case 'SHIPPING':
          queryBuilder.andWhere('shipment.status = :shippingStatus', { shippingStatus: ShipmentStatus.SHIPPING_IN_PROGRESS });
          break;
        case 'ARRIVED':
          queryBuilder.andWhere('shipment.status = :arrivedStatus', { arrivedStatus: ShipmentStatus.ARRIVED_DESTINATION });
          break;
      }
    }
    // ✅ Filtre facture : à envoyer / envoyée / statut exact
    const invoiceStatuses = resolveInvoiceStatusFilter(invoiceStatus);
    if (invoiceStatuses) {
      queryBuilder.andWhere('shipment.invoiceSendStatus IN (:...invoiceStatuses)', { invoiceStatuses });
    }
    if (search && search.trim() !== '') {
      queryBuilder.andWhere(
        `(shipment.trackingNumber LIKE :search OR
    shipment.clientName LIKE :search OR
    shipment.clientPhone LIKE :search OR
    shipment.pin LIKE :search OR
    shipment.fournisseurName LIKE :search OR
    shipment.fournisseurPhone LIKE :search OR
    shipment.loyaltyCode LIKE :search OR
    shipment.loyaltyCodeFournisseur LIKE :search OR
    lta.ltaNumber LIKE :search OR
    lta.externalLtaNumber LIKE :search OR
    user.fullName LIKE :search OR
    user.email LIKE :search OR
    user.phone LIKE :search OR
    fournisseur.fullName LIKE :search OR
    fournisseur.phone LIKE :search OR
    fournisseur.email LIKE :search OR
    pickupCompany.companyName LIKE :search OR
    shippingCompany.companyName LIKE :search OR
    deliveryCompany.companyName LIKE :search)`,
        { search: `%${search}%` },
      );
    }

    // ✅ Optimisé : page d'identifiants d'abord (sans jointures si pas de recherche),
    //    puis les relations des 10-20 colis de la page, chargées par lots (une requête par relation).
    const idQb = queryBuilder.clone();
    if (!search || search.trim() === '') {
      idQb.expressionMap.joinAttributes = [];
      idQb.expressionMap.relationIdAttributes = [];
      idQb.expressionMap.relationCountAttributes = [];
    }
    idQb.select(['shipment.id', 'shipment.createdAt']);
    const total = await idQb.getCount();
    const pageRows = await idQb
      .orderBy('shipment.createdAt', 'DESC')
      .skip(skip)
      .take(limit)
      .getMany();
    const pageIds = pageRows.map((r) => r.id);
    const loaded = pageIds.length
      ? await this.shipmentRepo.find({
          where: { id: In(pageIds) },
          relations: {
            package: true,
            pickupTransportType: true,
            user: true,
            fournisseur: true,
            trackings: true,
            ltaShipments: { lta: { tracking: true } },
            deliveryAddress: true,
            pickupCompany: { invoiceConfiguration: true },
            shippingCompany: { invoiceConfiguration: true },
            deliveryCompany: { invoiceConfiguration: true },
          } as any,
          relationLoadStrategy: 'query',
          loadEagerRelations: false,
        })
      : [];
    const byId = new Map(loaded.map((sh) => [sh.id, sh]));
    const shipments = pageIds.map((id) => byId.get(id)).filter((sh): sh is Shipment => !!sh);
    // ✅ invoiceSent (true/false) + invoiceLink sur chaque shipment
    shipments.forEach((sh) => withInvoiceInfo(sh as any));

    let filterMessage = '';
    if (type) filterMessage += ` type: ${type}`;
    if (status) filterMessage += ` statut: ${status}`;
    if (search) filterMessage += ` recherche: "${search}"`;

    const message = search || type || status
      ? await this.i18n.translate('shipment.list_filtered', lang, { count: shipments.length, filter: filterMessage })
      : shipments.length > 0
        ? await this.i18n.translate('shipment.list_success', lang, { count: shipments.length })
        : await this.i18n.translate('shipment.list_empty', lang);

    return {
      message,
      data: {
        data: shipments,
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
  async findAllWithoutLta(currentUser: UserEntity, ltaId?: string, lang: string = 'fr'): Promise<Shipment[]> {
    const ALLOWED_STATUSES = [
      'AT_ORIGIN_AGENCY',
      'AWAITING_SHIPPING',
      'SHIPPING_IN_PROGRESS',
      'ARRIVED_DESTINATION',
      'READY_FOR_DELIVERY',
      'DELIVERED',
      'TRANSIT',
      'COLLECTED',
    ];
    const activeCompanyId = currentUser.activeCompanyId;
    if (!activeCompanyId) {
      throw new BadRequestException(
        await this.i18n.translate('shipment.error.no_active_company', lang),
      );
    }
    const qb = this.shipmentRepo
      .createQueryBuilder('shipment')
      .distinct(true)
      .leftJoinAndSelect('shipment.package', 'package')
      .leftJoinAndSelect('shipment.pickupTransportType', 'pickupTransportType')
      .leftJoinAndSelect('shipment.user', 'user')
      .leftJoinAndSelect('shipment.trackings', 'trackings')
      .leftJoinAndSelect('shipment.deliveryAddress', 'deliveryAddress')
      .leftJoinAndSelect('shipment.pickupCompany', 'pickupCompany')
      .leftJoinAndSelect('shipment.shippingCompany', 'shippingCompany')
      .leftJoinAndSelect('shipment.deliveryCompany', 'deliveryCompany')
      .leftJoin('shipment.ltaShipments', 'ltaShipments')
      .where('shipment.shippingEnabled = :enabled', { enabled: true })
      .andWhere('shipment.status IN (:...statuses)', { statuses: ALLOWED_STATUSES })
      .andWhere(
        '(shipment.pickupCompanyId = :companyId OR shipment.shippingCompanyId = :companyId OR shipment.deliveryCompanyId = :companyId)',
        { companyId: activeCompanyId },
      );
    if (ltaId) {
      qb.andWhere('(ltaShipments.id IS NULL OR ltaShipments.ltaId = :ltaId)', { ltaId });
    } else {
      qb.andWhere('ltaShipments.id IS NULL');
    }
    return qb.orderBy('shipment.createdAt', 'DESC').getMany();
  }

  async findAllByUser(userId: string, lang: string = 'fr'): Promise<Shipment[]> {
    return this.shipmentRepo.find({
      where: { userId },
      relations: [
        'package',
        'pickupTransportType',
        'user',
        'trackings',
        'ltaShipments',
        'ltaShipments.lta',
        'deliveryAddress',
        'pickupCompany',
        'pickupCompany.invoiceConfiguration',      // âœ… AJOUT
        'shippingCompany',
        'shippingCompany.invoiceConfiguration',    // âœ… AJOUT
        'deliveryCompany',
        'deliveryCompany.invoiceConfiguration',    // âœ… AJOUT
      ],
      order: { createdAt: 'DESC' },
    });
  }

  async findOne(id: string, lang: string = 'fr'): Promise<Shipment> {
    const shipment = await this.shipmentRepo.findOne({
      where: { id },
      relations: [
        'package',
        'pickupTransportType',
        'user',
        'fournisseur',
        'trackings',
        'ltaShipments',
        'ltaShipments.lta',
        'deliveryAddress',
        'pickupCompany',
        'pickupCompany.invoiceConfiguration',      // âœ… AJOUT
        'shippingCompany',
        'shippingCompany.invoiceConfiguration',    // âœ… AJOUT
        'deliveryCompany',
        'deliveryCompany.invoiceConfiguration',    // âœ… AJOUT
      ],
    });
    if (!shipment) throw new NotFoundException(await this.i18n.translate('shipment.error.not_found', lang, { id }));
    // ✅ Facture (page publique) : versements de l'expédition, sans preuve ni encaisseur
    try {
      (shipment as any).partialPayments = await this.dataSource.query(
        `SELECT sp.reference, sp.amount, sp.currency, sp.method, sp.provider, sp.transactionReference, sp.paidAt, sp.createdAt,
                COALESCE(b.name, sp.branchName) AS branchName, c.name AS branchCity
           FROM shipment_payments sp
           LEFT JOIN branches b ON b.id = sp.branchId COLLATE utf8mb4_unicode_ci
           LEFT JOIN cities c ON c.id = b.cityId COLLATE utf8mb4_unicode_ci
          WHERE sp.shipmentId = ? AND sp.status = 'SUCCESS' ORDER BY COALESCE(sp.paidAt, sp.createdAt) ASC`,
        [shipment.id],
      );
    } catch {
      (shipment as any).partialPayments = [];
    }
    return shipment;
  }
  async update(
    id: string,
    updateShipmentDto: UpdateShipmentDto,
    currentUser: UserEntity,
    lang: string = 'fr',
  ): Promise<Shipment> {
    const shipment = await this.shipmentRepo.findOne({
      where: { id },
      relations: [
        'package',
        'pickupTransportType',
        'user',
        'trackings',
        'ltaShipments',
        'ltaShipments.lta',
        'deliveryAddress',
        'pickupCompany',
        'shippingCompany',
        'deliveryCompany',
      ],
    });
    if (!shipment) {
      throw new NotFoundException(await this.i18n.translate('shipment.error.not_found', lang, { id }));
    }
    if (shipment.userId !== currentUser.id) {
      throw new ForbiddenException(await this.i18n.translate('shipment.error.update_forbidden', lang));
    }

    const { pickupTransportTypeId, ...packageData } = updateShipmentDto;

    shipment.pickupEnabled = updateShipmentDto.pickupEnabled ?? shipment.pickupEnabled;
    shipment.shippingEnabled = updateShipmentDto.shippingEnabled ?? shipment.shippingEnabled;
    shipment.deliveryEnabled = updateShipmentDto.deliveryEnabled ?? shipment.deliveryEnabled;

    if (updateShipmentDto.pickupCompanyId !== undefined) shipment.pickupCompanyId = updateShipmentDto.pickupCompanyId;
    if (updateShipmentDto.shippingCompanyId !== undefined) shipment.shippingCompanyId = updateShipmentDto.shippingCompanyId;
    if (updateShipmentDto.deliveryCompanyId !== undefined) shipment.deliveryCompanyId = updateShipmentDto.deliveryCompanyId;

    if (pickupTransportTypeId) {
      const pickupTransport = await this.transportRepo.findOne({ where: { id: pickupTransportTypeId } });
      if (!pickupTransport) throw new NotFoundException(await this.i18n.translate('shipment.error.transport_not_found', lang, { id: pickupTransportTypeId }));
      shipment.pickupTransportType = pickupTransport;
    }

    Object.assign(shipment, updateShipmentDto);
    if (shipment.package) {
      Object.assign(shipment.package, packageData);
      await this.packageRepo.save(shipment.package);
    }
    await this.shipmentRepo.save(shipment);

    const updatedShipment = await this.shipmentRepo.findOne({
      where: { id },
      relations: [
        'package',
        'pickupTransportType',
        'user',
        'trackings',
        'ltaShipments',
        'ltaShipments.lta',
        'deliveryAddress',
        'pickupCompany',
        'shippingCompany',
        'deliveryCompany',
      ],
    });
    if (!updatedShipment) {
      throw new NotFoundException(await this.i18n.translate('shipment.error.update_reload_failed', lang));
    }
    return updatedShipment;
  }

  async remove(id: string, lang: string = 'fr'): Promise<{ message: string }> {
    const shipment = await this.findOne(id, lang);
    await this.shipmentRepo.remove(shipment);
    return { message: await this.i18n.translate('shipment.delete_success', lang) };
  }

  async collectShipment(
    shipmentId: string,
    user: UserEntity,
    body: CollectShipmentBodyDto,
    lang: string = 'fr',
  ): Promise<CollectShipmentResponseDto> {
    const {
      deliveryFrom,
      deliveryTo,
      deliveryAddressId,
      deliveryPrice,
      totalAmount,
      currency,
      provider,
      phone,
      amount,
      paymentMethod,
      pin,
    } = body;

    const shipment = await this.shipmentRepo.findOne({
      where: { id: shipmentId },
      relations: ['shippingCompany', 'pickupCompany', 'deliveryCompany', 'user'],
    });
    if (!shipment) throw new NotFoundException(await this.i18n.translate('shipment.error.not_found', lang, { id: shipmentId }));
    if (shipment.paid) {
      throw new BadRequestException(await this.i18n.translate('shipment.error.already_paid', lang));
    }
    if (Number((shipment as any).amountPaid || 0) > 0) {
      const rest = Math.round((Number(shipment.shippingPrice) - Number((shipment as any).amountPaid || 0)) * 100) / 100;
      throw new BadRequestException(`Des versements partiels existent déjà : il reste ${rest} ${shipment.currency || 'USD'} à payer, à encaisser avec les versements du shipment.`);
    }

    const user_active = await this.userRepo.findOne({ where: { id: user.id } });
    if (!user_active) {
      throw new BadRequestException(await this.i18n.translate('shipment.error.user_not_recognized', lang));
    }

    let selectedMethod: PaymentMethod = PaymentMethod.MOBILE_MONEY;
    let fpayTransactionId: string | null = null;
    let fpayReference: string | null = null;

    // ✅ Compte F-Pay qui encaisse les paiements de colis PAR F-PAY : LOGISTIQUE (FPAY_API_KEY_LOGISTIC)
    //    FPAY_SHIPMENT_ACCOUNT=HELP pour revenir au compte Favor Help.
    //    (Le Mobile Money reste enregistré sur le compte Favor Help, FPAY_API_KEY_HELP.)
    const shipmentAccount: 'HELP' | 'LOGISTIC' =
      String(process.env.FPAY_SHIPMENT_ACCOUNT || 'LOGISTIC').toUpperCase() === 'HELP' ? 'HELP' : 'LOGISTIC';

    // âœ… AJOUT FPAY - SHIPMENT
    if (paymentMethod === PaymentMethod.FPAY) {
      selectedMethod = PaymentMethod.FPAY;

      const amountToPay = totalAmount || 0;

      const fpayData = {
        amount: amountToPay,
        currency: currency || shipment.currency || 'USD',
        description: `Paiement du colis ${shipment.trackingNumber}`,
        access_token: body.access_token as string,
      };

      console.log('[Shipment] Tentative de paiement FPAY :', {
        userId: user.id,
        amount: fpayData.amount,
        currency: fpayData.currency,
        trackingNumber: shipment.trackingNumber,
        hasAccessToken: !!fpayData.access_token,
      });

      // ✅ Portefeuille F-Pay du client → compte LOGISTIQUE
      const fpayResponse = await this.fpayService.makePayment(fpayData, user, shipmentAccount);

      if (fpayResponse?.data?.transaction?.status === 'SUCCESS') {
        fpayTransactionId = fpayResponse.data.transaction.id;
        fpayReference = fpayResponse.data.transaction.reference;

        console.log('[Shipment] ✅ Paiement FPAY réussi:', {
          transactionId: fpayTransactionId,
          reference: fpayReference,
          amount: fpayResponse.data.transaction.amount,
        });
      }
    }
    // âœ… PAIEMENT MOBILE_MONEY (Pawapay)
    else {
      selectedMethod = PaymentMethod.MOBILE_MONEY;

      if (!provider || !phone) {
        throw new BadRequestException(
          await this.i18n.translate('shipment.error.pawapay_required', lang)
        );
      }

      const phon = phone.trim();
      if (!phon) {
        throw new BadRequestException(
          await this.i18n.translate('shipment.error.invalid_phone', lang)
        );
      }

      console.log('[Shipment] Paiement Mobile Money via Pawapay');

      const amountStr = totalAmount.toString();
      const pawapayData = { amount: amountStr, currency: currency || shipment.currency || 'USD', provider, phone: phon };

      try {
        // 🛡️ Paiement relié au colis + anti double débit
        const pawapayResponse = await this.pawapayService.createDepositSimple(pawapayData, undefined, {
          type: PaymentAttemptType.SHIPMENT,
          referenceId: shipment.id,
          referenceLabel: (shipment as any).trackingNumber ?? shipment.id,
          userId: user?.id ?? null,
          guard: true,
          lang,
        });
        console.log('[Shipment] Réponse Pawapay :', JSON.stringify(pawapayResponse, null, 2));

        const depositStatus = pawapayResponse.finalStatus?.data?.status;
        const failureReason = pawapayResponse.finalStatus?.data?.failureReason;

        console.log(`[Shipment] Statut final Pawapay: ${depositStatus}`);

        if (depositStatus === 'COMPLETED') {
          console.log('[Shipment] ✅ Paiement confirmé : COMPLETED');
          await this.pawapayService.markAttemptUsed(pawapayResponse?.attemptId, shipment.id).catch(() => undefined);
        } else if (depositStatus === 'REJECTED') {
          console.log('[Shipment] âŒ Paiement rejeté');
          if (failureReason?.failureMessage) {
            throw new BadRequestException(failureReason.failureMessage);
          }
          throw new BadRequestException(
            await this.i18n.translate('shipment.error.pawapay_failed', lang)
          );
        } else if (depositStatus === 'FAILED') {
          console.log('[Shipment] âŒ Paiement échoué');
          if (failureReason?.failureMessage) {
            throw new BadRequestException(failureReason.failureMessage);
          }
          throw new BadRequestException(
            await this.i18n.translate('shipment.error.pawapay_failed', lang)
          );
        } else if (depositStatus === 'CANCELED') {
          console.log('[Shipment] âŒ Paiement annulé');
          throw new BadRequestException('Le paiement a été annulé.');
        } else if (depositStatus === 'EXPIRED') {
          console.log('[Shipment] âŒ Paiement expiré');
          throw new BadRequestException('Le paiement a expiré. Veuillez réessayer.');
        } else if (depositStatus === 'TIMEOUT') {
          console.log('[Shipment] â³ Timeout du polling');
          throw new BadRequestException(
            'Le paiement est en attente de confirmation. Veuillez vérifier le statut plus tard.'
          );
        } else if (depositStatus === 'ACCEPTED' || depositStatus === 'PENDING' ||
          depositStatus === 'PROCESSING' || depositStatus === 'WAITING') {
          console.log(`[Shipment] â³ Statut en attente: ${depositStatus}`);
        } else {
          console.log(`[Shipment] âŒ Statut inconnu: ${depositStatus}`);
          throw new BadRequestException(
            await this.i18n.translate('shipment.error.pawapay_failed', lang)
          );
        }

        try {
          // Mobile Money enregistré dans F-Pay sur le compte Favor Help (FPAY_API_KEY_HELP)
          const fpayResponse = await this.fpayService.payWithMobileMoney(
            totalAmount,
            currency || shipment.currency || 'USD',
            `Paiement du colis ${shipment.trackingNumber}`,
            'MOBILE_MONEY',
            undefined,
            lang,
            'HELP',
          );

          if (fpayResponse?.data?.transaction?.status === 'SUCCESS') {
            fpayTransactionId = fpayResponse.data.transaction.id;
            fpayReference = fpayResponse.data.transaction.reference;
            console.log('[Shipment] ✅ FPAY Mobile Money réussi:', {
              transactionId: fpayTransactionId,
              reference: fpayReference,
            });
          } else {
            console.log('[Shipment] â ï¸ FPAY Mobile Money échoué (ignoré)');
          }
        } catch (error: any) {
          console.log('[Shipment] FPAY Mobile Money ignoré:', error.message);
        }

      } catch (error: any) {
        console.error('[Shipment] Erreur Pawapay:', error.message);

        if (error instanceof BadRequestException) {
          throw error;
        }

        throw new BadRequestException(
          error.message || await this.i18n.translate('shipment.error.pawapay_failed', lang)
        );
      }
    }

    // ✅ Fidélité : JAMAIS liée à un paiement — elle est payée à la création du shipment (createByAdmin)
    if (LOYALTY_ON_PAYMENT) {
      // ============================================
      // 🆕 FIDÉLITÉ - RÉCUPÉRATION DE L'ENTREPRISE ET POURCENTAGES
      // ============================================
      let loyaltyFeePercentage = 0;
      let loyaltyCode = shipment.loyaltyCode || undefined;
      let loyaltyCodeFournisseur = shipment.loyaltyCodeFournisseur || undefined;

      // Récupérer la company
      let mainCompany: CompanyEntity | null = shipment.shippingCompany || null;

      if (!mainCompany && shipment.pickupCompany) {
        mainCompany = shipment.pickupCompany;
      } else if (!mainCompany && shipment.deliveryCompany) {
        mainCompany = shipment.deliveryCompany;
      }

      if (!mainCompany && shipment.user?.activeCompanyId) {
        mainCompany = await this.companyRepo.findOne({
          where: { id: shipment.user.activeCompanyId },
        });
      }

      console.log('[Fidelity] ðŸ” Company trouvée:', mainCompany?.id || 'Non trouvée');

      // Récupérer les paramètres de la company
      if (mainCompany) {
        const companySettings = await this.companySettingsRepo.findOne({
          where: { companyId: mainCompany.id },
        });

        if (companySettings) {
          loyaltyFeePercentage = 0; // loyaltyFeeFixed retiré du calcul
          console.log('[Fidelity] ðŸ” Pourcentage récupéré:', loyaltyFeePercentage);
        } else {
          loyaltyFeePercentage = 5.00;
          console.log('[Fidelity] â ï¸ Aucun paramètre, utilisation de 5% par défaut');
        }
      } else {
        loyaltyFeePercentage = 5.00;
        console.log('[Fidelity] â ï¸ Aucune company, utilisation de 5% par défaut');
      }

      // ============================================
      // 🆕 CALCUL DES FRAIS (50% CLIENT / 50% FOURNISSEUR)
      // ============================================
      // ✅ Fidélité = clientTotal / supplierTotal (sans loyaltyFeeFixed)
      const loyaltyFeeClient = Number(Number(shipment.clientTotal ?? 0).toFixed(2));
      const loyaltyFeeFournisseur = Number(Number(shipment.supplierTotal ?? 0).toFixed(2));

      console.log('[Fidelity] ðŸ” Répartition des frais:', {
        loyaltyFeeClient,
        loyaltyFeeFournisseur,
      });

      // ============================================
      // 🆕 PAIEMENT AU CLIENT (EXPÉDITEUR) - 50%
      // ============================================
      if ((false as boolean) && loyaltyCode && loyaltyFeeClient > 0) { // ✅ Fidélité payée UNIQUEMENT à la création (createByAdmin)
        const userLoyalty = await this.userLoyaltyRepo.findOne({
          where: { loyaltyCode: loyaltyCode, isActive: true },
          relations: ['user'],
        });

        if (userLoyalty) {
          const recipientUser = userLoyalty.user;

          if (recipientUser?.userIdFpay) {
            const fpayData = {
              userId: recipientUser.userIdFpay,
              amount: loyaltyFeeClient,
              description: `Frais de fidélité pour le colis ${shipment.trackingNumber}`,
              currency: shipment.currency || 'USD',
              countryCode: 'CD',
            };

            console.log('[Fidelity] 📤 Envoi FPAY au client:', fpayData);

            try {
              const fpayResponse = await this.fpayService.makeSendFidelite(fpayData, user_active);

              if (fpayResponse?.data?.transaction?.status === 'SUCCESS') {
                const loyaltyHistory = this.loyaltyHistoryRepo.create({
                  userId: recipientUser.id,
                  loyaltyId: userLoyalty.id,
                  points: Math.round(loyaltyFeeClient * 100),
                  pointsBefore: userLoyalty.pointsBalance,
                  pointsAfter: userLoyalty.pointsBalance + Math.round(loyaltyFeeClient * 100),
                  transactionType: LoyaltyTransactionType.EARN,
                  sourceType: LoyaltySourceType.SHIPMENT,
                  sourceId: shipment.id,
                  description: `Frais de fidélité pour l'expédition ${shipment.trackingNumber}`,
                  expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
                  isExpired: false,
                });
                await this.loyaltyHistoryRepo.save(loyaltyHistory);

                console.log(`[Fidelity] ✅ ${loyaltyFeeClient} USD envoyé au client (50%) ${recipientUser.id}`);
              }
            } catch (error) {
              console.error('[Fidelity] âŒ Erreur envoi FPAY client:', error.message);
            }
          }
        }
      }

      // ============================================
      // 🆕 PAIEMENT AU FOURNISSEUR - 50%
      // ============================================
      if ((false as boolean) && loyaltyCodeFournisseur && loyaltyFeeFournisseur > 0) { // ✅ Fidélité payée UNIQUEMENT à la création (createByAdmin)
        const fournisseurLoyalty = await this.userLoyaltyRepo.findOne({
          where: { loyaltyCode: loyaltyCodeFournisseur, isActive: true },
          relations: ['user'],
        });

        if (fournisseurLoyalty) {
          const recipientUser = fournisseurLoyalty.user;

          if (recipientUser?.userIdFpay) {
            const fpayData = {
              userId: recipientUser.userIdFpay,
              amount: loyaltyFeeFournisseur,
              description: `Frais de fidélité fournisseur pour le colis ${shipment.trackingNumber}`,
              currency: shipment.currency || 'USD',
              countryCode: 'CD',
            };

            console.log('[Fidelity] 📤 Envoi FPAY au fournisseur:', fpayData);

            try {
              const fpayResponse = await this.fpayService.makeSendFidelite(fpayData, user_active);

              if (fpayResponse?.data?.transaction?.status === 'SUCCESS') {
                const loyaltyHistory = this.loyaltyHistoryRepo.create({
                  userId: recipientUser.id,
                  loyaltyId: fournisseurLoyalty.id,
                  points: Math.round(loyaltyFeeFournisseur * 100),
                  pointsBefore: fournisseurLoyalty.pointsBalance,
                  pointsAfter: fournisseurLoyalty.pointsBalance + Math.round(loyaltyFeeFournisseur * 100),
                  transactionType: LoyaltyTransactionType.EARN,
                  sourceType: LoyaltySourceType.SHIPMENT,
                  sourceId: shipment.id,
                  description: `Frais de fidélité fournisseur pour l'expédition ${shipment.trackingNumber}`,
                  expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
                  isExpired: false,
                });
                await this.loyaltyHistoryRepo.save(loyaltyHistory);

                console.log(`[Fidelity] ✅ ${loyaltyFeeFournisseur} USD envoyé au fournisseur (50%) ${recipientUser.id}`);
              }
            } catch (error) {
              console.error('[Fidelity] âŒ Erreur envoi FPAY fournisseur:', error.message);
            }
          }
        }
      }
    }

    // ============================================
    // SUITE DE LA COLLECTE
    // ============================================

    if (deliveryFrom !== undefined) shipment.deliveryFrom = deliveryFrom;
    if (deliveryTo !== undefined) shipment.deliveryTo = deliveryTo;
    if (deliveryAddressId !== undefined) shipment.deliveryAddressId = deliveryAddressId;
    if (deliveryPrice !== undefined) shipment.deliveryPrice = deliveryPrice;
    const now = new Date();
    shipment.paid = true;
    (shipment as any).amountPaid = Number(shipment.shippingPrice || amount || 0);
    (shipment as any).balanceDue = 0;
    (shipment as any).paymentStatus = 'PAID';
    shipment.pin = GeneratePin.generate();
    shipment.collectedAt = now;
    const operationReference = this.generateOperationReference();
    await this.shipmentRepo.save(shipment);

    // ✅ Enregistrement de l'opération
    const operationData: Partial<OperationEntity> = {
      debit: amount,
      credit: 0,
      shipmentId: shipment.id,
      designation: await this.i18n.translate('shipment.operation.payment_designation', lang, { trackingNumber: shipment.trackingNumber }),
      status: OperationStatus.ACCEPTED,
      userId: user_active.id,
      paymentMethod: selectedMethod,
      reference: operationReference,
    };

    if (selectedMethod === PaymentMethod.FPAY) {
      operationData.fpayTransactionId = fpayTransactionId || '';
      operationData.fpayReference = fpayReference || '';
    }

    if (selectedMethod === PaymentMethod.MOBILE_MONEY && provider) {
      operationData.provider = provider;
    }

    await this.operation.save(operationData);

    const clientPhone = shipment.clientPhone;
    if (clientPhone) {
      const message = await this.i18n.translate('shipment.sms.collection_confirm', lang, {
        trackingNumber: shipment.trackingNumber,
        amount: totalAmount,
        currency: currency || shipment.currency || 'USD',
        pin: shipment.pin,
      });

      await this.pushNotificationHelper.sendAll({
        userId: shipment.userId || undefined,
        phoneNumber: clientPhone,
        smsBody: message,
        smsCategory: SmsCategory.SHIPMENT,
        smsReferenceId: shipment.id,
        smsReferenceType: 'SHIPMENT_COLLECT',
      });
    }

    return {
      data: shipment,
      shipmentId: shipment.id,
      amountCollected: totalAmount,
      status: shipment.status,
      deliveryFrom: shipment.deliveryFrom,
      deliveryTo: shipment.deliveryTo,
      deliveryAddressId: shipment.deliveryAddressId,
      deliveryPrice: shipment.deliveryPrice,
      totalPrice: shipment.totalPrice,
    };
  }

  async collectShipmentAdmin(
    shipmentId: string,
    user: UserEntity,
    body: CollectShipmentBodyAdminDto,
    lang: string = 'fr',
  ): Promise<CollectShipmentResponseDto> {
    const { amount, password } = body;
    const operationReference = this.generateOperationReference();
    const userActive = await this.userRepo.findOne({ where: { id: user.id } });
    if (!userActive) throw new BadRequestException(await this.i18n.translate('shipment.error.user_not_recognized', lang));
    if (!userActive.password) throw new BadRequestException(await this.i18n.translate('shipment.error.admin_password_missing', lang));
    const isPasswordValid = await bcrypt.compare(password, userActive.password);
    if (!isPasswordValid) throw new BadRequestException(await this.i18n.translate('shipment.error.invalid_admin_password', lang));

    const shipment = await this.shipmentRepo.findOne({
      where: { id: shipmentId },
      relations: ['package', 'trackings', 'shippingCompany', 'user', 'pickupCompany', 'deliveryCompany'],
    });
    if (!shipment) throw new NotFoundException(await this.i18n.translate('shipment.error.not_found', lang, { id: shipmentId }));
    if (shipment.paid) throw new BadRequestException(await this.i18n.translate('shipment.error.already_paid', lang));
    if (shipment.shippingPrice === null || shipment.shippingPrice === undefined) {
      throw new BadRequestException(await this.i18n.translate('shipment.error.no_price', lang));
    }
    if (Number((shipment as any).amountPaid || 0) > 0) {
      const rest = Math.round((Number(shipment.shippingPrice) - Number((shipment as any).amountPaid || 0)) * 100) / 100;
      throw new BadRequestException(`Des versements partiels existent déjà : encaissez le reste (${rest} ${shipment.currency || 'USD'}) avec les versements du shipment.`);
    }
    if (shipment.shippingPrice !== amount) {
      throw new BadRequestException(await this.i18n.translate('shipment.error.amount_mismatch', lang, { amount, expected: shipment.shippingPrice }));
    }

    return this.completeShipmentCollection(shipment.id, userActive, amount, lang, { recordOperation: true, operationReference });
  }

  /**
   * ✅ Fin de l'encaissement d'un shipment (paiement complet) : fidélité, PIN, collectedAt, opération, SMS.
   * Utilisé par l'encaissement admin en une fois ET par le dernier versement partiel (une seule fois).
   */
  async completeShipmentCollection(
    shipmentId: string,
    userActive: UserEntity,
    amount: number,
    lang: string = 'fr',
    opts: { recordOperation?: boolean; operationReference?: string; loyalty?: boolean; keepPin?: boolean; notifyClient?: boolean } = {},
  ): Promise<CollectShipmentResponseDto> {
    const operationReference = opts.operationReference || this.generateOperationReference();
    const shipment = await this.shipmentRepo.findOne({
      where: { id: shipmentId },
      relations: ['package', 'trackings', 'shippingCompany', 'user', 'pickupCompany', 'deliveryCompany'],
    });
    if (!shipment) throw new NotFoundException(await this.i18n.translate('shipment.error.not_found', lang, { id: shipmentId }));
    if (shipment.paid) return { message: await this.i18n.translate('shipment.collect_admin_success', lang), data: shipment };


    // ✅ Fidélité : JAMAIS liée à un paiement — elle est payée à la création du shipment (createByAdmin)
    if (LOYALTY_ON_PAYMENT && opts.loyalty === true) {
      // ============================================
      // 🆕 RÉCUPÉRATION DE L'ENTREPRISE ET DE SES POURCENTAGES
      // ============================================
      let loyaltyFeePercentage = 0;

      // 1ï¸âƒ£ Récupérer la company
      let mainCompany: CompanyEntity | null = shipment.shippingCompany || null;

      if (!mainCompany && shipment.pickupCompany) {
        mainCompany = shipment.pickupCompany;
      } else if (!mainCompany && shipment.deliveryCompany) {
        mainCompany = shipment.deliveryCompany;
      }

      if (!mainCompany && shipment.user?.activeCompanyId) {
        mainCompany = await this.companyRepo.findOne({
          where: { id: shipment.user.activeCompanyId },
        });
      }

      console.log('[Fidelity] ðŸ” Company trouvée:', mainCompany?.id || 'Non trouvée');

      // 2ï¸âƒ£ Récupérer les paramètres de la company
      if (mainCompany) {
        const companySettings = await this.companySettingsRepo.findOne({
          where: { companyId: mainCompany.id },
        });

        if (companySettings) {
          // ✅ Récupérer le pourcentage total (5%)
          loyaltyFeePercentage = 0; // loyaltyFeeFixed retiré du calcul
          console.log('[Fidelity] ðŸ” Pourcentage total récupéré:', loyaltyFeePercentage);
        } else {
          // Fallback si pas de paramètres
          loyaltyFeePercentage = 5.00;
          console.log('[Fidelity] â ï¸ Aucun paramètre trouvé, utilisation de 5% par défaut');
        }
      } else {
        // Fallback si pas de company
        loyaltyFeePercentage = 5.00;
        console.log('[Fidelity] â ï¸ Aucune company trouvée, utilisation de 5% par défaut');
      }

      // ============================================
      // 🆕 CALCUL DES FRAIS (50% CLIENT / 50% FOURNISSEUR)
      // ============================================
      // ✅ Fidélité = clientTotal / supplierTotal (sans loyaltyFeeFixed)
      const loyaltyFeeClient = Number(Number(shipment.clientTotal ?? 0).toFixed(2));
      const loyaltyFeeFournisseur = Number(Number(shipment.supplierTotal ?? 0).toFixed(2));

      console.log('[Fidelity] ðŸ” Répartition des frais:', {
        loyaltyFeeClient,
        loyaltyFeeFournisseur,
      });

      // ============================================
      // 🆕 RÉCUPÉRATION DES CODES DE FIDÉLITÉ
      // ============================================
      const loyaltyCode = shipment.loyaltyCode || undefined;
      const loyaltyCodeFournisseur = shipment.loyaltyCodeFournisseur || undefined;

      console.log('[Fidelity] ðŸ” Code client:', loyaltyCode);
      console.log('[Fidelity] ðŸ” Code fournisseur:', loyaltyCodeFournisseur);

      // ============================================
      // 🆕 PAIEMENT AU CLIENT (EXPÉDITEUR) - 50%
      // ============================================
      if ((false as boolean) && loyaltyCode && loyaltyFeeClient > 0) { // ✅ Fidélité payée UNIQUEMENT à la création (createByAdmin)
        const userLoyalty = await this.userLoyaltyRepo.findOne({
          where: { loyaltyCode: loyaltyCode, isActive: true },
          relations: ['user'],
        });

        if (userLoyalty) {
          const recipientUser = userLoyalty.user;

          console.log('[Fidelity] ðŸ” Paiement client - 50%:', {
            loyaltyFeeClient,
            recipientId: recipientUser?.id,
          });

          if (recipientUser?.userIdFpay) {
            const fpayData = {
              userId: recipientUser.userIdFpay,
              amount: loyaltyFeeClient,
              description: `Frais de fidélité pour le colis ${shipment.trackingNumber}`,
              currency: shipment.currency || 'USD',
              countryCode: 'CD',
            };

            const fpayResponse = await this.fpayService.makeSendFidelite(fpayData, userActive);

            if (fpayResponse?.data?.transaction?.status === 'SUCCESS') {
              const loyaltyHistory = this.loyaltyHistoryRepo.create({
                userId: recipientUser.id,
                loyaltyId: userLoyalty.id,
                points: Math.round(loyaltyFeeClient * 100),
                pointsBefore: userLoyalty.pointsBalance,
                pointsAfter: userLoyalty.pointsBalance + Math.round(loyaltyFeeClient * 100),
                transactionType: LoyaltyTransactionType.EARN,
                sourceType: LoyaltySourceType.SHIPMENT,
                sourceId: shipment.id,
                description: `Frais de fidélité pour l'expédition ${shipment.trackingNumber}`,
                expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
                isExpired: false,
              });
              await this.loyaltyHistoryRepo.save(loyaltyHistory);

              console.log(`[Fidelity] ✅ ${loyaltyFeeClient} USD envoyé au client (50%) ${recipientUser.id}`);
            }
          }
        }
      }

      // ============================================
      // 🆕 PAIEMENT AU FOURNISSEUR - 50%
      // ============================================
      if ((false as boolean) && loyaltyCodeFournisseur && loyaltyFeeFournisseur > 0) { // ✅ Fidélité payée UNIQUEMENT à la création (createByAdmin)
        const fournisseurLoyalty = await this.userLoyaltyRepo.findOne({
          where: { loyaltyCode: loyaltyCodeFournisseur, isActive: true },
          relations: ['user'],
        });

        if (fournisseurLoyalty) {
          const recipientUser = fournisseurLoyalty.user;

          console.log('[Fidelity] ðŸ” Paiement fournisseur - 50%:', {
            loyaltyFeeFournisseur,
            recipientId: recipientUser?.id,
          });

          if (recipientUser?.userIdFpay) {
            const fpayData = {
              userId: recipientUser.userIdFpay,
              amount: loyaltyFeeFournisseur,
              description: `Frais de fidélité fournisseur pour le colis ${shipment.trackingNumber}`,
              currency: shipment.currency || 'USD',
              countryCode: 'CD',
            };

            const fpayResponse = await this.fpayService.makeSendFidelite(fpayData, userActive);

            if (fpayResponse?.data?.transaction?.status === 'SUCCESS') {
              const loyaltyHistory = this.loyaltyHistoryRepo.create({
                userId: recipientUser.id,
                loyaltyId: fournisseurLoyalty.id,
                points: Math.round(loyaltyFeeFournisseur * 100),
                pointsBefore: fournisseurLoyalty.pointsBalance,
                pointsAfter: fournisseurLoyalty.pointsBalance + Math.round(loyaltyFeeFournisseur * 100),
                transactionType: LoyaltyTransactionType.EARN,
                sourceType: LoyaltySourceType.SHIPMENT,
                sourceId: shipment.id,
                description: `Frais de fidélité fournisseur pour l'expédition ${shipment.trackingNumber}`,
                expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
                isExpired: false,
              });
              await this.loyaltyHistoryRepo.save(loyaltyHistory);

              console.log(`[Fidelity] ✅ ${loyaltyFeeFournisseur} USD envoyé au fournisseur (50%) ${recipientUser.id}`);
            }
          }
        }
      }
    }

    // ============================================
    // SUITE DE LA COLLECTE ADMIN
    // ============================================
    const now = new Date();
    shipment.paid = true;
    shipment.isPaid = true;
    (shipment as any).amountPaid = Math.max(Number((shipment as any).amountPaid || 0), Number(shipment.shippingPrice || amount || 0));
    (shipment as any).balanceDue = 0;
    (shipment as any).paymentStatus = 'PAID';
    // PIN de retrait : celui déjà envoyé au client est gardé (versements partiels)
    if (!(opts.keepPin && shipment.pin)) shipment.pin = GeneratePin.generate();
    if (!(opts.keepPin && shipment.collectedAt)) shipment.collectedAt = now;
    const ship = await this.shipmentRepo.save(shipment);

    if (opts.recordOperation !== false) await this.operation.save({
      debit: amount,
      credit: 0,
      shipmentId: shipment.id,
      designation: await this.i18n.translate('shipment.operation.admin_payment_designation', lang, { trackingNumber: shipment.trackingNumber }),
      status: OperationStatus.ACCEPTED,
      userId: userActive.id,
      paymentMethod: PaymentMethod.CASH,
      provider: 'ADMIN_CASH_DESK',
      reference: operationReference,
    });

    if (opts.notifyClient !== false && shipment.clientPhone) {
      const message = await this.i18n.translate('shipment.sms.collection_confirm', lang, {
        trackingNumber: shipment.trackingNumber,
        amount: amount,
        currency: shipment.currency || 'USD',
        pin: shipment.pin,
      });

      await this.pushNotificationHelper.sendAll({
        userId: shipment.userId || undefined,
        phoneNumber: shipment.clientPhone,
        smsBody: message,
        smsCategory: SmsCategory.SHIPMENT,
        smsReferenceId: shipment.id,
        smsReferenceType: 'SHIPMENT_COLLECT_ADMIN',
      });
    }

    return {
      message: await this.i18n.translate('shipment.collect_admin_success', lang),
      data: ship,
    };
  }

  async confirmPickupByPin(
    pin: string,
    user: UserEntity,
    lang: string = 'fr',
  ): Promise<{ message?: string; shipment?: Shipment }> {
    const userFull = await this.userRepo.findOne({
      where: { id: user.id },
      relations: [
        'activeCompany',
        'userHasCompany',
        'userHasCompany.company',
        'userHasCompany.branch',
        'userPlatformRoles',
        'userPlatformRoles.platform',
        'userPlatformRoles.role',
      ],
    });
    if (!userFull) throw new NotFoundException(await this.i18n.translate('shipment.error.user_not_found', lang, { id: user.id }));

    const isSuperAdmin = userFull.role === UserRole.SUPER_ADMIN;
    const isLinkedToLogistique = userFull.userPlatformRoles?.some(
      (upr) => upr.platform?.key === 'LOGISTIQUE' && upr.role != null,
    );
    if (!isSuperAdmin && !isLinkedToLogistique) {
      throw new ForbiddenException(await this.i18n.translate('shipment.error.pin_access_denied', lang));
    }

    const shipment = await this.shipmentRepo.findOne({
      where: { pin },
      relations: [
        'package',
        'user',
        'userAssign',
        'deliveryAddress',
        'pickupCompany',
        'shippingCompany',
        'deliveryCompany',
        'ltaShipments',
        'ltaShipments.lta',
      ],
    });
    if (!shipment) throw new NotFoundException(await this.i18n.translate('shipment.error.pin_not_found', lang));
    if (shipment.status === ShipmentStatus.COLLECTED) {
      throw new BadRequestException(await this.i18n.translate('shipment.error.already_collected', lang));
    }

    await this.dataSource.transaction(async (manager) => {
      shipment.status = ShipmentStatus.COLLECTED;
      shipment.userAssignId = userFull.id;
      shipment.collectedAt = new Date();
      await manager.save(shipment);
    });

    const activeCompanyId = userFull.activeCompanyId;
    let targetBranchId: string | undefined;
    if (activeCompanyId) {
      const activeUserHasCompany = userFull.userHasCompany?.find(
        (uhc) => uhc.company?.id === activeCompanyId,
      );
      targetBranchId = activeUserHasCompany?.branchId;
      if (!targetBranchId) {
        const firstBranch = await this.branchRepo.findOne({
          where: { company_id: activeCompanyId },
          order: { createdAt: 'ASC' },
        });
        targetBranchId = firstBranch?.id;
      }
    }

    // ✅ Le colis quitte la branche : le stock restant diminue automatiquement
    await this.branchStockService.autoWithdrawForShipment(shipment.id, userFull, targetBranchId);

    let recipients: UserEntity[] = [];
    let userIds: string[] = [];
    if (activeCompanyId && targetBranchId) {
      userIds = await this.permissionHelper.getUsersWithManagePermissionOnResource(
        activeCompanyId,
        targetBranchId,
        'RETRAITS',
      );
      if (userIds.length) recipients = await this.userRepo.findByIds(userIds);
    }
    const uniqueRecipients = recipients.filter(
      (r, i, self) => self.findIndex((u) => u.id === r.id) === i,
    );

    const clientInfo = {
      clientName: shipment.clientName || shipment.user?.fullName || 'Client',
      clientPhone: shipment.clientPhone || shipment.user?.phone || 'Non renseigné',
      trackingNumber: shipment.trackingNumber,
      email: shipment.user?.email || 'Non renseigné',
    };
    const notificationData = {
      id: shipment.id,
      trackingNumber: shipment.trackingNumber,
      clientName: clientInfo.clientName,
      clientPhone: clientInfo.clientPhone,
      clientEmail: clientInfo.email,
      collectedAt: shipment.collectedAt,
      collectedBy: userFull.fullName || userFull.email,
      status: shipment.status,
    };

    for (const recipient of uniqueRecipients) {
      await this.notificationsService.sendNotificationToUser(
        recipient.id,
        await this.i18n.translate('shipment.notification.collected_title', lang),
        await this.i18n.translate('shipment.notification.collected_body', lang, {
          trackingNumber: clientInfo.trackingNumber,
          clientName: clientInfo.clientName,
          clientPhone: clientInfo.clientPhone,
        }),
        NotificationType.LOGISTIC,
        notificationData,
      );
    }

    const updatedShipment = await this.shipmentRepo.findOne({
      where: { id: shipment.id },
      relations: [
        'user',
        'package',
        'deliveryAddress',
        'pickupCompany',
        'shippingCompany',
        'deliveryCompany',
      ],
    });

    return {
      message: await this.i18n.translate('shipment.collect_success', lang),
      shipment: updatedShipment || shipment,
    };
  }

  async findAllByUserAssign(
    userAssignId: string,
    page: number = 1,
    limit: number = 5,
    lang: string = 'fr',
  ): Promise<{ data: Shipment[]; total: number; page: number; limit: number }> {
    const skip = (page - 1) * limit;
    const [data, total] = await this.shipmentRepo.findAndCount({
      where: { userAssignId },
      relations: [
        'package',
        'pickupTransportType',
        'user',
        'trackings',
        'ltaShipments',
        'ltaShipments.lta',
        'deliveryAddress',
      ],
      order: { collectedAt: 'DESC' },
      skip,
      take: limit,
    });
    return { data, total, page, limit };
  }
}

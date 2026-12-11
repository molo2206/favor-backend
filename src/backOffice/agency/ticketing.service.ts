import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  TicketBooking, TicketPassenger, TicketPayment, TicketRefund, TicketSegment, TicketSupplier, TicketingSettings,
} from './entities/ticketing.entity';
import { BranchScopeHelper } from 'src/branch-context/branch-scope.helper';
import { SmsService } from 'src/users/utility/sms/sms.service';
import { MailService } from 'src/email/email.service';
import { renderHtmlToPdf } from 'src/common/pdf/html-to-pdf';

const num = (v: any) => Number(v ?? 0) || 0;
function ref(prefix: string): string {
  const y = new Date().getFullYear();
  const n = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${y}-${n}`;
}

@Injectable()
export class TicketingService {
  constructor(
    @InjectRepository(TicketSupplier) private readonly supplierRepo: Repository<TicketSupplier>,
    @InjectRepository(TicketBooking) private readonly bookingRepo: Repository<TicketBooking>,
    @InjectRepository(TicketSegment) private readonly segmentRepo: Repository<TicketSegment>,
    @InjectRepository(TicketPassenger) private readonly passengerRepo: Repository<TicketPassenger>,
    @InjectRepository(TicketPayment) private readonly paymentRepo: Repository<TicketPayment>,
    @InjectRepository(TicketRefund) private readonly refundRepo: Repository<TicketRefund>,
    @InjectRepository(TicketingSettings) private readonly settingsRepo: Repository<TicketingSettings>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly branchScope: BranchScopeHelper,
    @Optional() private readonly sms?: SmsService,
    @Optional() private readonly mail?: MailService,
  ) {}

  // =========================================================
  // 📩 Notification client à la création (message + facture e-mail)
  // =========================================================
  private esc(v: any): string {
    return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  private money(n: any, currency: string): string {
    const v = num(n).toFixed(2).replace('.', ',');
    const cur = currency === 'USD' ? '$US' : currency;
    return `${v} ${cur}`;
  }
  private frDate(d: any): string {
    if (!d) return '—';
    try { return new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }); } catch { return '—'; }
  }
  private frDateTime(d: any): string {
    if (!d) return '—';
    try {
      const dt = new Date(d);
      return `${dt.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })} à ${dt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
    } catch { return '—'; }
  }
  private tripLabel(t?: string): string {
    return t === 'ROUND_TRIP' ? 'Aller-retour' : t === 'MULTI' ? 'Multi-destinations' : 'Aller simple';
  }
  private paxLabel(t?: string): string {
    return t === 'CHD' ? 'Enfant' : t === 'INF' ? 'Bébé' : 'Adulte';
  }

  /** Charge les infos de l'entreprise + config facture (couleur dynamique). */
  private async loadInvoiceConfig(companyId?: string): Promise<any> {
    const def = { companyName: '', logo: null, email: null, phone: null, address: null, rccm: null, website: null, bgColor: '#0118d8' };
    if (!companyId) return def;
    try {
      const rows = await this.dataSource.query(
        `SELECT c.companyName AS companyName, COALESCE(ic.logo, c.logo) AS logo,
                ic.email AS email, ic.phone AS phone, ic.address AS address, ic.rccm AS rccm,
                ic.website AS website,
                COALESCE(ic.bgColor, c.bgColor) AS bgColor
           FROM company c
           LEFT JOIN invoice_configuration ic ON ic.companyId = c.id
          WHERE c.id = ? LIMIT 1`,
        [companyId],
      );
      const r = Array.isArray(rows) && rows[0] ? rows[0] : {};
      return {
        companyName: r.companyName || '',
        logo: r.logo || null,
        email: r.email || null,
        phone: r.phone || null,
        address: r.address || null,
        rccm: r.rccm || null,
        website: r.website || null,
        bgColor: r.bgColor || '#0118d8', // 🎨 défaut si NULL
      };
    } catch { return def; }
  }

  /** Construit la facture HTML (même mise en page que la facture back-office), couleur = bgColor. */
  private buildBookingInvoiceHtml(b: any, cfg: any): string {
    const color = cfg.bgColor || '#0118d8';
    const cur = b.currency || 'USD';
    const segments: any[] = b.segments || [];
    const passengers: any[] = b.passengers || [];
    const payments: any[] = (b.payments || []).filter((p: any) => p.direction === 'IN');
    const paxCount = passengers.length || 1;
    // Liste de CHAQUE trajet (aller-retour / multi-segments)
    const route = segments.length
      ? segments.map((s: any) => `${this.esc(s.origin || '—')} → ${this.esc(s.destination || '—')}`).join(' ; ')
      : '—';
    const total = num(b.totalSale);
    const paid = num(b.amountPaidByClient);
    const reste = +(total - paid).toFixed(2);

    const th = (t: string, align = 'left') =>
      `<td style="background:${color};color:#fff;padding:10px 12px;font-weight:bold;text-align:${align};font-size:13px;">${t}</td>`;

    const volsRows = segments.length
      ? segments.map((s) => `
        <tr>
          <td style="padding:10px 12px;border-bottom:1px solid #eee;">${this.esc(s.flightNumber || '—')}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #eee;">${this.esc(s.origin || '—')} → ${this.esc(s.destination || '—')}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #eee;">${this.frDateTime(s.checkinAt)}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #eee;">${this.frDateTime(s.departureAt)}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #eee;">${this.frDateTime(s.arrivalAt)}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #eee;">${this.esc(s.cabinClass || '—')}</td>
        </tr>`).join('')
      : `<tr><td colspan="6" style="padding:10px 12px;color:#888;">—</td></tr>`;

    const paxRows = passengers.length
      ? passengers.map((p) => `
        <tr>
          <td style="padding:10px 12px;border-bottom:1px solid #eee;">${this.esc(p.fullName || '—')}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #eee;">${this.paxLabel(p.paxType)}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #eee;">${this.esc(p.ticketNumber || '—')}</td>
        </tr>`).join('')
      : `<tr><td colspan="3" style="padding:10px 12px;color:#888;">—</td></tr>`;

    const payRows = payments.length
      ? payments.map((p) => `
        <tr>
          <td style="padding:10px 12px;border-bottom:1px solid #eee;">${this.frDate(p.paidAt)}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #eee;">${this.esc(p.method || '—')}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #eee;">${this.esc(p.reference || '—')}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #eee;text-align:right;">${this.money(p.amount, cur)}</td>
        </tr>`).join('')
      : `<tr><td colspan="4" style="padding:10px 12px;color:#888;">—</td></tr>`;

    const payStatus = b.clientPaymentStatus === 'PAYE' ? 'Payé' : b.clientPaymentStatus === 'PARTIEL' ? 'Partiel' : 'Impayé';

    return `
<div style="font-family:Arial,Helvetica,sans-serif;color:#222;max-width:760px;margin:0 auto;padding:24px;">
  <!-- En-tête -->
  <table width="100%" style="border-collapse:collapse;">
    <tr>
      <td style="vertical-align:top;">
        ${cfg.logo ? `<img src="${this.esc(cfg.logo)}" alt="logo" style="height:54px;margin-bottom:8px;" />` : ''}
        <div style="font-weight:bold;font-size:15px;">${this.esc(cfg.companyName || '')}</div>
        ${cfg.address ? `<div style="font-size:12px;color:#555;">Adresse : ${this.esc(cfg.address)}</div>` : ''}
        ${cfg.rccm ? `<div style="font-size:12px;color:#555;">RCCM : ${this.esc(cfg.rccm)}</div>` : ''}
        ${cfg.phone ? `<div style="font-size:12px;color:#555;">Tél. : ${this.esc(cfg.phone)}</div>` : ''}
        ${cfg.email ? `<div style="font-size:12px;color:#555;">E-mail : ${this.esc(cfg.email)}</div>` : ''}
        ${cfg.website ? `<div style="font-size:12px;color:#555;">Site : ${this.esc(cfg.website)}</div>` : ''}
      </td>
      <td style="vertical-align:top;text-align:right;">
        <div style="font-weight:bold;">${this.esc(b.clientName || '')}</div>
        <div style="margin-top:28px;font-size:28px;font-weight:bold;color:${color};">FACTURE</div>
        <div style="font-size:16px;letter-spacing:1px;color:${color};">${this.esc(b.reference)}</div>
      </td>
    </tr>
  </table>

  <!-- Mot d'accueil personnalisé avec le nom de l'entreprise -->
  <div style="margin-top:16px;font-size:13px;color:#333;background:#f6f7ff;border-left:4px solid ${color};padding:12px 14px;">
    Bonjour <b>${this.esc(b.clientName || 'cher client')}</b>, vous avez réservé votre billet${cfg.companyName ? ` chez <b>${this.esc(cfg.companyName)}</b>` : ''}.
    Voici votre facture${route && route !== '—' ? ` pour le trajet <b>${route}</b>` : ''}. Merci de votre confiance.
  </div>

  <div style="margin-top:14px;font-size:13px;">
    <b>Date</b>&nbsp;&nbsp;${this.frDate(b.issueDate || b.createdAt)}<br/>
    <b>Paiement</b>&nbsp;&nbsp;${payStatus}<br/>
    <b>Imprimé le</b>&nbsp;&nbsp;${this.frDateTime(new Date())}
  </div>

  <!-- Désignation -->
  <table width="100%" style="border-collapse:collapse;margin-top:18px;">
    <tr>${th('Désignation')}${th('Montant', 'right')}</tr>
    <tr>
      <td style="padding:12px;border-bottom:1px solid #eee;">
        <div style="font-weight:bold;">Billet d'avion (${paxCount} passager${paxCount > 1 ? 's' : ''})</div>
        <div style="font-size:12px;color:#666;">${this.tripLabel(b.tripType)} · ${route}</div>
      </td>
      <td style="padding:12px;border-bottom:1px solid #eee;text-align:right;">${this.money(total, cur)}</td>
    </tr>
  </table>

  <!-- Totaux -->
  <table width="55%" align="right" style="border-collapse:collapse;margin-top:16px;">
    <tr><td style="padding:10px 12px;border:1px solid #eee;font-weight:bold;">Total</td><td style="padding:10px 12px;border:1px solid #eee;text-align:right;font-weight:bold;">${this.money(total, cur)}</td></tr>
    <tr><td style="padding:10px 12px;border:1px solid #eee;">Déjà payé</td><td style="padding:10px 12px;border:1px solid #eee;text-align:right;">${this.money(paid, cur)}</td></tr>
    <tr><td style="padding:10px 12px;background:${color};color:#fff;font-weight:bold;">Reste à payer</td><td style="padding:10px 12px;background:${color};color:#fff;text-align:right;font-weight:bold;">${this.money(reste, cur)}</td></tr>
  </table>
  <div style="clear:both;"></div>

  <!-- Vols -->
  <h3 style="margin:26px 0 8px;font-size:16px;">Vols</h3>
  <table width="100%" style="border-collapse:collapse;">
    <tr>${th('Vol')}${th('Trajet')}${th('Enregistrement (check-in)')}${th('Date et heure de départ')}${th("Date et heure d'arrivée")}${th('Classe')}</tr>
    ${volsRows}
  </table>

  <!-- Passagers -->
  <h3 style="margin:26px 0 8px;font-size:16px;">Passagers</h3>
  <table width="100%" style="border-collapse:collapse;">
    <tr>${th('Nom complet')}${th('Type')}${th('N° billet')}</tr>
    ${paxRows}
  </table>

  <!-- Paiements -->
  <h3 style="margin:26px 0 8px;font-size:16px;">Paiements reçus</h3>
  <table width="100%" style="border-collapse:collapse;">
    <tr>${th('Date')}${th('Moyen')}${th('Référence')}${th('Montant', 'right')}</tr>
    ${payRows}
  </table>

  <!-- Pied -->
  <div style="text-align:center;margin-top:30px;font-size:12px;color:#777;">
    <div style="color:${color};font-weight:bold;">${this.esc(cfg.companyName || '')}</div>
    ${[cfg.address, cfg.phone ? 'Tél. : ' + cfg.phone : '', cfg.email ? 'E-mail : ' + cfg.email : '', cfg.website].filter(Boolean).map((x: string) => this.esc(x)).join(' — ')}
    <div style="margin-top:4px;">Document généré électroniquement — Valable sans signature manuscrite.</div>
  </div>
</div>`;
  }

  /** Notifie le client : message (SMS + WhatsApp) + facture e-mail. Non bloquant. */
  private async notifyBookingCreated(bookingId: string, companyId?: string) {
    try {
      const full: any = await this.getBooking(bookingId);
      // 🏢 On charge l'entreprise EN PREMIER : son nom sert au SMS ET à l'e-mail.
      const cfg = await this.loadInvoiceConfig(companyId);
      const companyName = (cfg?.companyName || '').trim();

      // 🧭 Trajets : on liste CHAQUE segment (ex. aller-retour → "GOM → NBO ; NBO → GOM")
      const segs: any[] = full.segments || [];
      const firstSeg = segs[0] || {};
      const route = segs.length
        ? segs.map((s: any) => `${s.origin || '—'} → ${s.destination || '—'}`).join(' ; ')
        : '';
      const trajetLabel = segs.length > 1 ? 'Trajets' : 'Trajet';
      const depart = firstSeg.departureAt ? this.frDateTime(firstSeg.departureAt) : '';

      const cur = full.currency || 'USD';
      const total = num(full.totalSale);

      // 📩 Message (SMS + WhatsApp) — enrichi et personnalisé avec le nom de l'entreprise
      if (full.clientPhone && this.sms) {
        const msg = [
          companyName ? `${companyName} ,` : '',   // 🏢 commence par le nom de l'entreprise
          `Cher client, votre billet a été réservé avec succès.`,
          `Réf : ${full.reference}.`,
          route ? `${trajetLabel} : ${route}.` : '',
          depart ? `Départ : ${depart}.` : '',
          `Montant : ${this.money(total, cur)}.`,
          full.pnr ? `PNR : ${full.pnr}.` : '',
          companyName ? `Merci de votre confiance — ${companyName}.` : `Merci de votre confiance.`,
        ].filter(Boolean).join(' ');
        this.sms.sendSms(full.clientPhone, msg).catch(() => { /* best-effort */ });
      }

      // 📄 Facture e-mail (couleur dynamique) + PIÈCE JOINTE PDF
      if (full.clientEmail && this.mail) {
        const html = this.buildBookingInvoiceHtml(full, cfg);
        const subject = companyName
          ? `Votre billet ${full.reference} — ${companyName}`
          : `Votre billet ${full.reference}`;
        const pdfName = `Facture-${full.reference}.pdf`;
        try {
          // Génère le PDF de la même facture (Chromium partagé) puis l'attache à l'e-mail
          const pdf = await renderHtmlToPdf(html);
          await this.mail.sendRawHtmlWithPdf(full.clientEmail, subject, html, pdf, pdfName);
        } catch {
          // Repli : si la génération PDF échoue, on envoie au moins la facture HTML
          this.mail.sendRawHtml(full.clientEmail, subject, html).catch(() => { /* best-effort */ });
        }
      }
    } catch { /* best-effort : ne bloque jamais la création */ }
  }

  // ---------- Paramètres billetterie (frais plateforme) ----------
  async getSettings(user: any) {
    const companyId = user?.activeCompanyId;
    const s = companyId ? await this.settingsRepo.findOne({ where: { companyId } }) : null;
    return s || { companyId: companyId ?? null, platformPercent: 0 };
  }

  async upsertSettings(dto: any, user: any) {
    // Entreprise de la requête uniquement : un companyId envoyé par le client ne vaut que pour SUPER_ADMIN
    const companyId = (user?.role === 'SUPER_ADMIN' && dto?.companyId) || user?.activeCompanyId;
    if (!companyId) throw new BadRequestException('Entreprise introuvable');
    const pct = num(dto?.platformPercent);
    if (pct < 0 || pct > 100) throw new BadRequestException('Le frais plateforme (%) doit être entre 0 et 100.');
    let s = await this.settingsRepo.findOne({ where: { companyId } });
    if (!s) s = this.settingsRepo.create({ companyId });
    s.platformPercent = pct;
    return this.settingsRepo.save(s);
  }

  /** % de frais plateforme à appliquer : dto prioritaire, sinon paramètre de l'entreprise, sinon 0. */
  private async resolvePlatformPercent(companyId?: string, dto?: any): Promise<number> {
    if (dto?.platformPercent != null) return num(dto.platformPercent);
    if (companyId) {
      const s = await this.settingsRepo.findOne({ where: { companyId } });
      if (s) return num(s.platformPercent);
    }
    return 0;
  }

  private isSuperAdmin(user: any): boolean {
    return user?.role === 'SUPER_ADMIN';
  }

  /**
   * Résout entreprise + branche actives de l'utilisateur CONNECTÉ.
   * Source de vérité : contexte de la requête (middleware : x-company-id / x-branch-id vérifiés).
   * Replis successifs : table users → 1ʳᵉ entreprise du lien → branche principale.
   * Le front n'envoie jamais companyId/branchId : tout est récupéré ici.
   */
  private async resolveScope(_dto: any, user: any): Promise<{ companyId: string; branchId?: string }> {
    let companyId: string | null = null;
    let branchId: string | null = null;

    // 1) 🏢 Contexte de la REQUÊTE (middleware : en-tête x-company-id / x-branch-id du back-office, vérifiés)
    //    La table users n'est qu'un repli : sa valeur est partagée par toutes les applis (Favor Admin, mobile…)
    //    et faisait créer / refuser des éléments « d'une autre entreprise ».
    companyId = user?.activeCompanyId ?? null;
    branchId = user?.activeBranchId ?? null;

    // 2) Repli : table users (anciens clients sans contexte de requête)
    if (!companyId && user?.id) {
      try {
        const r = await this.dataSource.query('SELECT activeCompanyId, activeBranchId FROM users WHERE id = ? LIMIT 1', [user.id]);
        if (Array.isArray(r) && r[0]) {
          companyId = r[0].activeCompanyId ?? null;
          branchId = branchId ?? r[0].activeBranchId ?? null;
        }
      } catch { /* ignore */ }
    }

    // Transversal sans branche choisie : en LECTURE (_dto === null), aucune restriction de branche ;
    // à la création, repli sur la branche principale ci-dessous pour estampiller l'élément.
    const seesAllBranches = Boolean(user?.isCrossBranch) && !branchId && _dto === null;

    // 3) Repli : 1ère entreprise du lien utilisateur
    if (!companyId) {
      const list = Array.isArray(user?.userHasCompany) ? user.userHasCompany : [];
      companyId = list[0]?.company?.id ?? list[0]?.companyId ?? null;
    }
    if (!companyId) throw new BadRequestException("Aucune entreprise active : sélectionnez une entreprise.");

    // 4) Repli : branche PRINCIPALE de l'entreprise (ne doit jamais dire « aucune branche »)
    if (!branchId && !seesAllBranches) {
      try {
        const main = await this.dataSource.query(
          'SELECT id FROM branches WHERE company_id = ? AND isMain = 1 AND (deleted = 0 OR deleted IS NULL) LIMIT 1',
          [companyId],
        );
        if (Array.isArray(main) && main[0]) branchId = main[0].id;
        if (!branchId) {
          const any = await this.dataSource.query('SELECT id FROM branches WHERE company_id = ? LIMIT 1', [companyId]);
          if (Array.isArray(any) && any[0]) branchId = any[0].id;
        }
      } catch { /* branchId null si introuvable */ }
    }
    return { companyId, branchId: branchId ?? undefined };
  }

  /**
   * 🔒 Filtre une liste par ENTREPRISE active + BRANCHE active (contexte de la requête, voir resolveScope).
   *    Entreprise/branche = celles de la requête (middleware). Même SUPER_ADMIN est filtré.
   */
  private async applyScope(qb: any, alias: string, user: any) {
    // ⚠️ SANS EXCEPTION : même SUPER_ADMIN est filtré par son entreprise + sa branche actives.
    const { companyId, branchId } = await this.resolveScope(null, user);
    qb.andWhere(`${alias}.companyId = :__sCompanyId`, { __sCompanyId: companyId });          // 🏢 entreprise active
    if (branchId) {
      qb.andWhere(`(${alias}.branchId = :__sBranchId OR ${alias}.branchId IS NULL)`, { __sBranchId: branchId }); // 🔒 branche active
    }
  }

  /** Filtre par ENTREPRISE active (compat). Préférer applyScope. */
  private applyCompany(qb: any, alias: string, user: any) {
    if (!this.isSuperAdmin(user) && user?.activeCompanyId) {
      qb.andWhere(`${alias}.companyId = :__activeCompanyId`, { __activeCompanyId: user.activeCompanyId });
    }
  }

  /**
   * Vérifie qu'un enregistrement appartient à l'entreprise + la branche actives (sauf SUPER_ADMIN).
   * Le périmètre de référence est résolu par resolveScope (contexte de la requête).
   */
  private async assertScope(entity: any, user: any) {
    if (!user) return; // appels internes (création, notification) : pas de garde
    // ⚠️ SANS EXCEPTION : même SUPER_ADMIN ne peut ouvrir que son entreprise + sa branche actives.
    const { companyId, branchId } = await this.resolveScope(null, user);
    if (companyId && entity?.companyId && entity.companyId !== companyId) {
      throw new ForbiddenException("Accès refusé : cet élément appartient à une autre entreprise.");
    }
    if (branchId && entity?.branchId && entity.branchId !== branchId) {
      throw new ForbiddenException("Accès refusé : cet élément appartient à une autre branche.");
    }
  }

  // ---------- Fournisseurs ----------
  async createSupplier(dto: any, user: any) {
    const { companyId, branchId } = await this.resolveScope(dto, user);
    return this.supplierRepo.save(this.supplierRepo.create({
      ...dto,
      gainPercent: dto?.gainPercent != null ? Number(dto.gainPercent) : 0, // 📈 gain en %
      companyId,   // 🏢 entreprise (obligatoire)
      branchId,    // 🔒 branche (obligatoire)
      createdById: user?.id,
    }));
  }

  /** Consulter un fournisseur (contrôle entreprise + branche active). */
  async getSupplier(id: string, user?: any) {
    const s = await this.supplierRepo.findOne({ where: { id } });
    if (!s || s.deleted) throw new NotFoundException('Fournisseur introuvable');
    await this.assertScope(s, user); // 🔒 entreprise + branche active
    return s;
  }

  /** Modifier un fournisseur (même contrôle d'entreprise/branche que les dossiers). */
  async updateSupplier(id: string, dto: any, user?: any) {
    const s = await this.getSupplier(id, user);
    delete dto.companyId; delete dto.branchId; delete dto.createdById; // on ne change pas l'appartenance
    if (dto.gainPercent != null) dto.gainPercent = Number(dto.gainPercent); // 📈 gain en %
    Object.assign(s, dto);
    return this.supplierRepo.save(s);
  }
  async listSuppliers(user: any) {
    const qb = this.supplierRepo.createQueryBuilder('s').where('s.deleted = 0');
    await this.applyScope(qb, 's', user); // 🏢 entreprise active + 🔒 branche active (table users)
    return qb.orderBy('s.name', 'ASC').getMany();
  }

  // ---------- Calcul marge + répartition (plateforme vs agence) ----------
  //   marge         = vente − achat
  //   platformShare = marge × platformPercent/100   (frais plateforme)
  //   agencyShare   = marge − platformShare          (tout le reste = agence)
  private applyMargin(b: TicketBooking, platformPercent: number) {
    const pct = Math.min(100, Math.max(0, num(platformPercent)));
    b.grossMargin = +(num(b.totalSale) - num(b.totalPurchase)).toFixed(2);
    b.platformPercent = pct;
    b.platformShare = +((b.grossMargin * pct) / 100).toFixed(2);
    b.agencyShare = +(b.grossMargin - b.platformShare).toFixed(2);
  }

  // ---------- Création dossier ----------
  async createBooking(dto: any, user: any) {
    const scope = await this.resolveScope(dto, user);
    const b = this.bookingRepo.create({
      reference: dto.reference || ref('BIL'),
      clientId: dto.clientId,
      clientName: dto.clientName,
      clientPhone: dto.clientPhone,
      clientEmail: dto.clientEmail,
      tripType: dto.tripType || 'ONE_WAY',
      supplierId: dto.supplierId,
      supplierRef: dto.supplierRef,
      pnr: dto.pnr,
      currency: dto.currency || 'USD',
      totalPurchase: num(dto.totalPurchase),
      totalSale: num(dto.totalSale),
      fees: num(dto.fees),
      status: dto.status || 'DEVIS',
      issueDate: dto.issueDate,
      notes: dto.notes,
      companyId: scope.companyId,   // 🏢 entreprise (obligatoire)
      branchId: scope.branchId,     // 🔒 branche (obligatoire)
      agentId: dto.agentId ?? user?.id,
      createdById: user?.id,
    });
    const platformPercent = await this.resolvePlatformPercent(b.companyId, dto);
    this.applyMargin(b, platformPercent);
    const saved = await this.bookingRepo.save(b);

    for (const s of dto.segments || []) {
      await this.segmentRepo.save(this.segmentRepo.create({ ...s, bookingId: saved.id, branchId: saved.branchId }));
    }
    for (const p of dto.passengers || []) {
      await this.passengerRepo.save(this.passengerRepo.create({ ...p, bookingId: saved.id, branchId: saved.branchId }));
    }

    // 📩 Notifier le client (message + facture e-mail) — non bloquant
    this.notifyBookingCreated(saved.id, saved.companyId).catch(() => { /* best-effort */ });

    return this.getBooking(saved.id);
  }

  async listBookings(query: any, user: any) {
    const qb = this.bookingRepo.createQueryBuilder('b').where('b.deleted = 0');
    if (query?.status) qb.andWhere('b.status = :s', { s: query.status });
    if (query?.clientId) qb.andWhere('b.clientId = :c', { c: query.clientId });
    if (query?.supplierId) qb.andWhere('b.supplierId = :sup', { sup: query.supplierId });
    if (query?.search?.trim()) qb.andWhere('(b.reference LIKE :q OR b.pnr LIKE :q OR b.clientName LIKE :q)', { q: `%${query.search.trim()}%` });
    await this.applyScope(qb, 'b', user); // 🏢 entreprise active + 🔒 branche active (table users)
    qb.orderBy('b.createdAt', 'DESC');
    const page = Math.max(1, Number(query?.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query?.limit) || 20));
    const [data, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async getBooking(id: string, user?: any) {
    const b = await this.bookingRepo.findOne({ where: { id } });
    if (!b) throw new NotFoundException('Dossier introuvable');
    await this.assertScope(b, user); // 🔒 entreprise + branche active (ignoré pour appels internes / SUPER_ADMIN)
    // 🔼 ORDRE CROISSANT : 1er trajet, 2e trajet… (par date de départ puis ordre de saisie)
    const segments = await this.segmentRepo.find({ where: { bookingId: id }, order: { departureAt: 'ASC', createdAt: 'ASC' } });
    const passengers = await this.passengerRepo.find({ where: { bookingId: id }, order: { createdAt: 'ASC' } });
    const payments = await this.paymentRepo.find({ where: { bookingId: id }, order: { paidAt: 'ASC' } });
    return { ...b, segments, passengers, payments };
  }

  async updateBooking(id: string, dto: any, user?: any) {
    const b = await this.bookingRepo.findOne({ where: { id } });
    if (!b) throw new NotFoundException('Dossier introuvable');
    await this.assertScope(b, user); // 🔒 entreprise + branche active
    delete dto.companyId; delete dto.branchId; // on ne change pas l'appartenance
    Object.assign(b, {
      clientId: dto.clientId ?? b.clientId,
      clientName: dto.clientName ?? b.clientName,
      clientPhone: dto.clientPhone ?? b.clientPhone,
      clientEmail: dto.clientEmail ?? b.clientEmail,
      supplierId: dto.supplierId ?? b.supplierId,
      pnr: dto.pnr ?? b.pnr,
      totalPurchase: dto.totalPurchase != null ? num(dto.totalPurchase) : b.totalPurchase,
      totalSale: dto.totalSale != null ? num(dto.totalSale) : b.totalSale,
      fees: dto.fees != null ? num(dto.fees) : b.fees,
      status: dto.status ?? b.status,
      issueDate: dto.issueDate ?? b.issueDate,
      notes: dto.notes ?? b.notes,
    });
    const platformPercent = await this.resolvePlatformPercent(b.companyId, dto);
    this.applyMargin(b, platformPercent);
    return this.bookingRepo.save(b);
  }

  // ---------- Paiements (client IN / fournisseur OUT) ----------
  async addPayment(bookingId: string, dto: any, user: any) {
    const b = await this.bookingRepo.findOne({ where: { id: bookingId } });
    if (!b) throw new NotFoundException('Dossier introuvable');
    await this.assertScope(b, user); // 🔒 entreprise + branche active
    const pay = await this.paymentRepo.save(this.paymentRepo.create({
      bookingId,
      direction: dto.direction === 'OUT' ? 'OUT' : 'IN',
      method: dto.method || 'CASH',
      amount: num(dto.amount),
      currency: dto.currency || b.currency,
      reference: dto.reference,
      paidAt: dto.paidAt ? new Date(dto.paidAt) : new Date(),
      agentId: user?.id,
      branchId: b.branchId,
      createdById: user?.id,
    }));

    // Recalcul des cumuls depuis les paiements
    const ins = await this.paymentRepo.find({ where: { bookingId, direction: 'IN' } });
    const outs = await this.paymentRepo.find({ where: { bookingId, direction: 'OUT' } });
    b.amountPaidByClient = +ins.reduce((s, p) => s + num(p.amount), 0).toFixed(2);
    b.amountPaidToSupplier = +outs.reduce((s, p) => s + num(p.amount), 0).toFixed(2);
    b.clientPaymentStatus = b.amountPaidByClient <= 0 ? 'IMPAYE' : b.amountPaidByClient >= num(b.totalSale) ? 'PAYE' : 'PARTIEL';
    b.supplierPaymentStatus = b.amountPaidToSupplier <= 0 ? 'A_PAYER' : b.amountPaidToSupplier >= num(b.totalPurchase) ? 'PAYE' : 'PARTIEL';
    if (b.status === 'EMIS' && b.clientPaymentStatus === 'PAYE') b.status = 'PAYE';
    else if (b.clientPaymentStatus === 'PARTIEL' && ['DEVIS', 'CONFIRME', 'EMIS'].includes(b.status)) b.status = 'PARTIEL';
    await this.bookingRepo.save(b);

    // Dette fournisseur
    if (pay.direction === 'OUT' && b.supplierId) {
      const sup = await this.supplierRepo.findOne({ where: { id: b.supplierId } });
      if (sup) { sup.balanceDue = +(num(sup.balanceDue) - num(pay.amount)).toFixed(2); await this.supplierRepo.save(sup); }
    }
    return this.getBooking(bookingId);
  }

  // ---------- Remboursement / annulation ----------
  async refund(bookingId: string, dto: any, user: any) {
    const b = await this.bookingRepo.findOne({ where: { id: bookingId } });
    if (!b) throw new NotFoundException('Dossier introuvable');
    await this.assertScope(b, user); // 🔒 entreprise + branche active
    const r = await this.refundRepo.save(this.refundRepo.create({
      bookingId,
      reason: dto.reason,
      penaltyAmount: num(dto.penaltyAmount),
      refundToClient: num(dto.refundToClient),
      refundFromSupplier: num(dto.refundFromSupplier),
      netResult: +(num(dto.refundFromSupplier) - num(dto.refundToClient) - num(dto.penaltyAmount)).toFixed(2),
      status: 'TRAITE',
      processedById: user?.id,
      branchId: b.branchId,
    }));
    b.status = 'REMBOURSE';
    await this.bookingRepo.save(b);
    return r;
  }

  // ---------- Tableau de bord ----------
  async dashboard(user: any) {
    const qb = this.bookingRepo.createQueryBuilder('b').where('b.deleted = 0');
    await this.applyScope(qb, 'b', user); // 🏢 entreprise active + 🔒 branche active (table users)
    const rows = await qb.select('b.status', 'status')
      .addSelect('COUNT(b.id)', 'count')
      .addSelect('SUM(b.totalSale)', 'ca')
      .addSelect('SUM(b.grossMargin)', 'marge')
      .addSelect('SUM(b.platformShare)', 'platforme')
      .addSelect('SUM(b.agencyShare)', 'agence')
      .groupBy('b.status').getRawMany();
    const ca = rows.reduce((s, r) => s + num(r.ca), 0);
    const marge = rows.reduce((s, r) => s + num(r.marge), 0);
    const platforme = rows.reduce((s, r) => s + num(r.platforme), 0);
    const agence = rows.reduce((s, r) => s + num(r.agence), 0);
    const count = rows.reduce((s, r) => s + num(r.count), 0);
    return { stats: { count, ca: +ca.toFixed(2), marge: +marge.toFixed(2), platforme: +platforme.toFixed(2), agence: +agence.toFixed(2) }, byStatus: rows };
  }
}

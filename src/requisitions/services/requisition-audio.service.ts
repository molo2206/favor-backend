import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { In } from 'typeorm';
import * as fs from 'fs/promises';
import { UserEntity } from 'src/users/entities/user.entity';
import { FilesService } from 'src/files/files.service';
import { ClientRequisition } from '../entities/requisition.entity';
import { ClientRequisitionItem } from '../entities/requisition-item.entity';
import { ClientRequisitionOffer } from '../entities/requisition-offer.entity';
import { ClientRequisitionAudio } from '../entities/requisition-audio.entity';
import { ClientRequisitionItemSupplier } from '../entities/requisition-item-supplier.entity';
import { REQ_EDITABLE, RequisitionChannel, RequisitionItemStatus, RequisitionOfferStatus, RequisitionStatus } from '../requisitions.enums';
import { AddRequisitionAudioDto, CompleteRequisitionDto, CreateAudioRequisitionDto, RemoveRequisitionAudioDto } from '../dto/requisitions.dto';
import { RequisitionsCommonService, reqReference } from './requisitions-common.service';
import { RequisitionsService } from './requisitions.service';

/** Durée maximale d'un audio : 5 minutes */
export const REQUISITION_AUDIO_MAX_SECONDS = 300;
/** Taille de sécurité côté serveur (un audio de 5 minutes pèse bien moins) */
const AUDIO_MAX_BYTES = 50 * 1024 * 1024;

/**
 * 🎤 RÉQUISITIONS PAR AUDIO
 * Le client qui n'a pas le temps ou ne sait pas écrire envoie un ou plusieurs audios (5 minutes au maximum chacun).
 * La demande est marquée « à compléter » : le commercial écoute, contacte le client sur WhatsApp,
 * puis complète le titre et les articles. Le client reçoit alors une notification.
 */
@Injectable()
export class RequisitionAudioService {
  private readonly logger = new Logger(RequisitionAudioService.name);

  constructor(
    private readonly common: RequisitionsCommonService,
    private readonly files: FilesService,
    private readonly requisitions: RequisitionsService,
  ) {}

  private get m() {
    return this.common.m;
  }

  private async removeTemps(files: Express.Multer.File[]) {
    for (const f of files || []) if (f?.path) await fs.unlink(f.path).catch(() => undefined);
  }

  /** Enregistre les audios (refuse tout audio de plus de 5 minutes) ; rien n'est gardé si un audio est refusé */
  private async saveAudios(requisitionId: string, files: Express.Multer.File[], durations: string | undefined, userId: string) {
    if (!files?.length) throw new BadRequestException('Aucun audio envoyé (champ « audios »).');
    const sent = String(durations || '').split(',').map((x) => Number(x.trim()));
    const saved: { url: string; durationSeconds: number | null; mimeType: string; size: number }[] = [];
    try {
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        if (f.size && f.size > AUDIO_MAX_BYTES) throw new BadRequestException(`L'audio « ${f.originalname} » est trop lourd.`);
        const d = await this.files.uploadFileDetailed(f, 'requisitions', { maxSize: AUDIO_MAX_BYTES });
        saved.push({ url: d.url, durationSeconds: null, mimeType: d.mimeType, size: d.size });
        if (d.kind !== 'AUDIO') throw new BadRequestException(`Le fichier « ${f.originalname} » n'est pas un audio.`);
        const measured = d.duration != null ? Number(d.duration) : NaN;
        const duration = Math.round(Number.isFinite(measured) && measured > 0 ? measured : Number.isFinite(sent[i]) && sent[i] > 0 ? sent[i] : 0);
        if (duration > REQUISITION_AUDIO_MAX_SECONDS + 1) {
          throw new BadRequestException(`Chaque audio dure 5 minutes au maximum (« ${f.originalname} » dure ${Math.floor(duration / 60)} min ${duration % 60} s).`);
        }
        saved[saved.length - 1].durationSeconds = duration || null;
      }
    } catch (e) {
      for (const s of saved) await this.files.deleteFileByUrl(s.url).catch(() => undefined);
      throw e;
    } finally {
      await this.removeTemps(files);
    }
    return this.m.save(
      ClientRequisitionAudio,
      saved.map((s) => this.m.create(ClientRequisitionAudio, { requisitionId, ...s, uploadedById: userId })),
    );
  }

  // ============================================================
  // CLIENT
  // ============================================================

  /** Nouvelle réquisition envoyée en audio (aucun article à écrire) */
  async createFromAudio(dto: CreateAudioRequisitionDto, files: Express.Multer.File[], user: UserEntity) {
    if (!files?.length) {
      await this.removeTemps(files);
      throw new BadRequestException('Aucun audio envoyé (champ « audios »).');
    }
    const r = await this.m.save(
      ClientRequisition,
      this.m.create(ClientRequisition, {
        reference: reqReference('REQ'),
        clientUserId: user.id,
        clientName: (user as any).fullName ?? null,
        clientPhone: dto.clientPhone || (user as any).phone || null,
        clientEmail: (user as any).email ?? null,
        title: dto.title?.trim() || null,
        deliveryCity: dto.deliveryCity?.trim() || null,
        deliveryAddress: dto.deliveryAddress?.trim() || null,
        note: dto.note?.trim() || null,
        channel: RequisitionChannel.APP,
        status: RequisitionStatus.NEW,
        needsCompletion: true,
        createdById: user.id,
      }),
    );
    let audios: ClientRequisitionAudio[];
    try {
      audios = await this.saveAudios(r.id, files, dto.durations, user.id);
    } catch (e) {
      await this.m.delete(ClientRequisition, { id: r.id }).catch(() => undefined);
      throw e;
    }
    await this.common.event(r.id, 'CREATED', `Demande envoyée en audio (${audios.length} audio(s)).`, user.id, true, { audioIds: audios.map((a) => a.id) });
    void this.common.notifyCompany(r, 'Nouvelle réquisition en audio', `${r.reference} : à écouter et à compléter.`, 'audio_created');
    return {
      message: 'Votre demande a été envoyée. Un commercial va écouter votre audio et vous contacter sur WhatsApp.',
      data: await this.requisitions.detailData(r, true),
    };
  }

  /** Ajouter un audio à sa réquisition (corriger ou compléter) */
  async addAudio(id: string, dto: AddRequisitionAudioDto, files: Express.Multer.File[], user: UserEntity) {
    const r = await this.common.load(id).catch(async (e) => {
      await this.removeTemps(files);
      throw e;
    });
    if (r.clientUserId !== user.id) {
      await this.removeTemps(files);
      throw new NotFoundException('Réquisition introuvable.');
    }
    if (!REQ_EDITABLE.includes(r.status)) {
      await this.removeTemps(files);
      throw new BadRequestException('Cette demande ne peut plus être modifiée.');
    }
    const audios = await this.saveAudios(r.id, files, dto.durations, user.id);
    r.needsCompletion = true;
    await this.m.save(ClientRequisition, r);
    await this.common.event(r.id, 'AUDIO_ADDED', `Audio ajouté par le client (${audios.length}).`, user.id, true, { audioIds: audios.map((a) => a.id) });
    void this.common.notifyCompany(r, 'Nouvel audio sur une réquisition', `${r.reference} : le client a ajouté un audio.`, 'audio_added');
    return { message: 'Audio ajouté. Le commercial va en tenir compte.', data: await this.requisitions.detailData(r, true) };
  }

  // ============================================================
  // COMMERCIAL (Favor Group)
  // ============================================================

  /** Compléter la réquisition après l'écoute et l'échange sur WhatsApp : titre, articles ajoutés ou retirés */
  async complete(id: string, dto: CompleteRequisitionDto, staff: UserEntity, companyId: string) {
    await this.common.assertGroupCompany(companyId);
    const r = await this.common.loadForCompany(id, companyId, true);
    if (!REQ_EDITABLE.includes(r.status)) throw new BadRequestException('Cette demande ne peut plus être modifiée.');

    const existing = await this.m.find(ClientRequisitionItem, { where: { requisitionId: r.id }, order: { position: 'ASC' } });
    const remove = [...new Set(dto.removeItemIds || [])];
    if (remove.length) {
      const known = new Set(existing.map((i) => i.id));
      const unknown = remove.filter((x) => !known.has(x));
      if (unknown.length) throw new BadRequestException('Un article à retirer ne fait pas partie de cette demande.');
      const offers = await this.m.find(ClientRequisitionOffer, {
        where: { requisitionId: r.id, status: In([RequisitionOfferStatus.PROPOSED, RequisitionOfferStatus.ACCEPTED]) },
      });
      const inOffer = new Set(offers.flatMap((o) => (o.lines || []).map((l) => l.itemId)).filter(Boolean) as string[]);
      const blocked = existing.filter((i) => remove.includes(i.id) && inOffer.has(i.id)).map((i) => i.name);
      if (blocked.length) throw new BadRequestException(`Ces articles sont dans une offre en cours et ne peuvent pas être retirés : ${blocked.join(', ')}.`);
    }
    const added = dto.items || [];
    const left = existing.length - remove.length + added.length;
    if (left < 1) throw new BadRequestException('La demande doit avoir au moins un article.');

    if (remove.length) {
      await this.m.delete(ClientRequisitionItemSupplier, { itemId: In(remove) });
      await this.m.delete(ClientRequisitionItem, { id: In(remove), requisitionId: r.id });
    }
    if (added.length) {
      const start = existing.reduce((mx, i) => Math.max(mx, Number(i.position) || 0), -1) + 1;
      await this.m.save(
        ClientRequisitionItem,
        added.map((it, i) =>
          this.m.create(ClientRequisitionItem, {
            requisitionId: r.id,
            name: it.name.trim(),
            description: it.description?.trim() || null,
            quantity: it.quantity ?? 1,
            searchLocation: it.searchLocation?.trim() || null,
            searchNote: it.searchNote?.trim() || null,
            exampleUrl: it.exampleUrl?.trim() || null,
            photos: [],
            status: RequisitionItemStatus.PENDING,
            position: start + i,
          }),
        ),
      );
    }
    if (dto.title !== undefined) r.title = dto.title?.trim() || null;
    if (dto.deliveryCity !== undefined) r.deliveryCity = dto.deliveryCity?.trim() || null;
    if (dto.deliveryAddress !== undefined) r.deliveryAddress = dto.deliveryAddress?.trim() || null;
    if (!r.assignedToId) r.assignedToId = staff.id;
    r.needsCompletion = false;
    await this.m.save(ClientRequisition, r);

    const parts = [added.length ? `${added.length} article(s) ajouté(s)` : '', remove.length ? `${remove.length} retiré(s)` : ''].filter(Boolean).join(', ');
    await this.common.event(r.id, 'COMPLETED', `Demande complétée par le commercial${parts ? ` : ${parts}` : ''}.`, staff.id, true, {
      addedItems: added.length,
      removedItemIds: remove,
    });
    void this.common.notifyClient(r, 'Votre demande est complétée', `${r.reference} : vérifiez les articles notés par le commercial.`, 'completed');
    return { message: 'Réquisition complétée. Le client a été prévenu.', data: await this.requisitions.detailData(r, false, companyId) };
  }

  /**
   * 🚫 Retirer un audio contraire à notre éthique (insultes, contenu choquant, sans rapport…).
   * Le fichier est supprimé du stockage ; le motif reste dans l'historique interne ; le client est prévenu.
   */
  async removeAudio(id: string, audioId: string, dto: RemoveRequisitionAudioDto, staff: UserEntity, companyId: string) {
    await this.common.assertGroupCompany(companyId);
    const r = await this.common.loadForCompany(id, companyId, false);
    const a = await this.m.findOne(ClientRequisitionAudio, { where: { id: audioId, requisitionId: r.id } });
    if (!a) throw new NotFoundException('Audio introuvable dans cette réquisition.');
    const reason = dto.reason.trim();
    if (!reason) throw new BadRequestException('Indiquez le motif du retrait.');

    await this.m.delete(ClientRequisitionAudio, { id: a.id });
    await this.files.deleteFileByUrl(a.url).catch((e) => this.logger.warn(`Audio non supprimé du stockage: ${e?.message}`));

    // Plus d'audio et aucun article : il n'y a plus rien à compléter
    const [left, items] = await Promise.all([
      this.m.count(ClientRequisitionAudio, { where: { requisitionId: r.id } }),
      this.m.count(ClientRequisitionItem, { where: { requisitionId: r.id } }),
    ]);
    if (!left && r.needsCompletion && items > 0) {
      r.needsCompletion = false;
      await this.m.save(ClientRequisition, r);
    }

    await this.common.event(r.id, 'AUDIO_REMOVED', `Audio retiré : ${reason}`, staff.id, false, { audioId: a.id, url: a.url, durationSeconds: a.durationSeconds ?? null });
    await this.common.event(r.id, 'AUDIO_REMOVED', 'Un audio a été retiré car il ne respecte pas nos règles.', staff.id, true);
    void this.common.notifyClient(r, 'Audio retiré', `${r.reference} : un audio a été retiré car il ne respecte pas nos règles.`, 'audio_removed');
    return { message: 'Audio retiré. Le client a été prévenu.', data: await this.requisitions.detailData(r, false, companyId) };
  }
}

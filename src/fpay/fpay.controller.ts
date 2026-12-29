import { timingSafeEqual } from 'crypto';
// src/modules/fpay/fpay.controller.ts
import {
    Controller, Post, Get, Body, HttpCode, HttpStatus, UseGuards,
    Query, Res, Ip, Logger,
    HttpException,
    Headers,
    Param
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { Response } from 'express';
import { FpayService } from './fpay.service';
import { FpayPaymentDto } from './dto/payment.dto';
import { FpaySendDto } from './dto/send.dto';
import { FpayResponse, PaymentResponseDto } from './dto/response.dto';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { UserEntity } from 'src/users/entities/user.entity';
import { AuthLoginDto } from './dto/link-user.dto';
import { FpayCashoutConfirmDto, FpayCashoutRequestDto } from './dto/cashout.dto';
import * as crypto from 'crypto';
import { UsersService } from 'src/users/users.service';

@ApiTags('FPAY')
@Controller('fpay')
export class FpayController {
    private readonly logger = new Logger(FpayController.name);

    constructor(
        private readonly fpayService: FpayService,
        private readonly usersService: UsersService,
    ) { }

    // ============================================================
    // 1. AUTHENTIFICATION - REDIRIGE VERS FPAY
    // ============================================================
    @Post('link-user')
    async linkUserFromFpay(
        @Body() body: {
            systemUserId: string;
            fpayUserId: string;
            accessToken?: string;
            refreshToken?: string;
        },
        @Res() res: Response,
        @Headers('x-fpay-link-secret') linkSecret?: string,
    ) {
        try {
            // 🛡️ Rappel de F-Pay, sans connexion : avant, n'importe qui pouvait lier n'importe quel compte Favor
            //    à son propre compte F-Pay (et détourner par exemple les retraits d'un chauffeur).
            const expected = String(process.env.FPAY_LINK_CALLBACK_SECRET ?? '');
            if (expected) {
                const a = Buffer.from(String(linkSecret ?? ''));
                const b = Buffer.from(expected);
                if (a.length !== b.length || !timingSafeEqual(a, b)) {
                    return res.status(401).json({ success: false, message: 'Rappel de liaison non autorisé' });
                }
            } else if (String(process.env.FPAY_LINK_ALLOW_NO_SECRET ?? '').toLowerCase() !== 'true') {
                // 🛡️ 28/12/2026 : sans secret configuré, le rappel est REFUSÉ (avant : accepté avec un simple avertissement)
                this.logger.error('FPAY_LINK_CALLBACK_SECRET non défini : rappel de liaison F-Pay refusé.');
                return res.status(503).json({ success: false, message: 'Liaison F-Pay momentanément indisponible' });
            } else {
                this.logger.warn('FPAY_LINK_ALLOW_NO_SECRET=true : rappel de liaison F-Pay accepté SANS secret (transition).');
            }
            const pendingUser = String(body?.systemUserId ?? '').trim();
            if (!pendingUser || !(await this.fpayService.consumeLinkPending(pendingUser))) {
                return res.status(403).json({
                    success: false,
                    message: "Aucune demande de liaison en cours pour ce compte : lancez la liaison depuis l'application Favor Help.",
                });
            }

            console.log('[Favor Help] 📥 Requête de lien reçue de FPay');

            // ✅ Nettoyer les identifiants (espace / retour de ligne venant de l'URL OAuth)
            const systemUserId = String(body?.systemUserId ?? '').trim();
            const fpayUserId = String(body?.fpayUserId ?? '').trim();
            console.log(`[Favor Help] systemUserId: "${systemUserId}"`);
            console.log(`[Favor Help] fpayUserId: "${fpayUserId}"`);

            if (!systemUserId) {
                console.error('[Favor Help] ❌ systemUserId manquant !');
                return res.status(400).json({
                    success: false,
                    message: 'systemUserId est requis',
                });
            }

            await this.fpayService.saveFpayUserId(systemUserId, fpayUserId);

            console.log('[Favor Help] ✅ Compte lié avec succès');

            return res.status(200).json({
                success: true,
                message: 'Compte lié avec succès',
                data: {
                    systemUserId: systemUserId,
                    fpayUserId: fpayUserId,
                },
            });

        } catch (error) {
            console.error('[Favor Help] ❌ Erreur:', error.message);
            return res.status(400).json({
                success: false,
                message: error.message || 'Erreur lors de la liaison',
            });
        }
    }

    // ============================================================
    // 2. LIAISON DIRECTE AVEC ACCESS_TOKEN
    // ============================================================
    @Post('link-with-token')
    @UseGuards(AuthentificationGuard)
    @HttpCode(HttpStatus.OK)
    @ApiBearerAuth()
    @ApiOperation({
        summary: 'Lier un compte FPay avec un access_token',
        description: 'Permet de lier un compte FPay en utilisant un access_token existant'
    })
    async linkWithToken(
        @Body() body: {
            access_token: string;
            refresh_token?: string;
        },
        @CurrentUser() user: UserEntity,
        @Res() res: Response,
    ): Promise<any> {
        try {
            if (!user) {
                return res.status(401).json({
                    success: false,
                    message: 'Utilisateur non authentifié',
                });
            }

            if (!body.access_token) {
                return res.status(400).json({
                    success: false,
                    message: 'access_token est requis pour la liaison',
                });
            }

            this.logger.log(`🔗 Liaison avec token pour l'utilisateur: ${user.id}`);

            const result = await this.fpayService.linkUserWithToken(
                body.access_token,
                user.id,
                body.refresh_token,
            );

            if (!result.success) {
                return res.status(400).json(result);
            }

            return res.status(200).json(result);

        } catch (error) {
            this.logger.error(`❌ Erreur: ${error.message}`);
            return res.status(500).json({
                success: false,
                message: error.message || 'Erreur lors de la liaison',
            });
        }
    }

    // ============================================================
    // 3. AUTHENTIFICATION (login)
    // ============================================================
    @Post('auth/link-user')
    @UseGuards(AuthentificationGuard)
    @HttpCode(HttpStatus.OK)
    async login(
        @Body() authDto: AuthLoginDto,
        @CurrentUser() user: UserEntity,
        @Res() res: Response,
    ): Promise<any> {
        try {
            const systemUserId = user?.id;

            if (!systemUserId) {
                this.logger.error('❌ Utilisateur non authentifié');
                return res.status(401).json({
                    status: 'error',
                    message: 'Utilisateur non authentifié',
                });
            }

            this.logger.log(`[Favor Help] 🔑 Utilisateur connecté: ${systemUserId}`);
            // 🛡️ Demande de liaison notée : le rappel de F-Pay pour ce compte sera accepté pendant 15 minutes
            await this.fpayService.markLinkPending(systemUserId);

            if (user.userIdFpay && user.isLink === true) {
                this.logger.log(`⚠️ Utilisateur ${systemUserId} est déjà lié au compte FPay ${user.userIdFpay}`);

                return res.status(400).json({
                    status: 'error',
                    message: 'Votre compte Favor Help est déjà lié à un compte FPay.',
                    data: {
                        isLinked: true,
                        userIdFpay: user.userIdFpay,
                    },
                });
            }

            if (!authDto || !authDto.phone || !authDto.password) {
                const fpayUrl = this.fpayService.getFpayApiUrl() || 'https://api-prod.f-pay.app';
                const authCode = crypto.randomBytes(32).toString('hex');
                const clientId = authDto?.clientId || 'web-client';
                const callbackUrl = process.env.OAUTH_CALLBACK_URL || `${this.fpayService.getFpayApiUrl()}/oauth/callback`;

                const redirectUrl = new URL(`${fpayUrl}/oauth/login`);
                redirectUrl.searchParams.set('client_id', clientId);
                redirectUrl.searchParams.set('code', authCode);
                redirectUrl.searchParams.set('system_user_id', systemUserId);
                redirectUrl.searchParams.set('redirect_uri', callbackUrl);

                this.logger.log(`🔗 URL OAuth FPay: ${redirectUrl.toString()}`);

                return res.json({
                    status: 'success',
                    message: 'Page OAuth FPay',
                    url: redirectUrl.toString(),
                    openInBrowser: redirectUrl.toString(),
                    systemUserId: systemUserId,
                });
            }

            const result = await this.fpayService.login(authDto, user.id);

            if (result.requiresOtp === true) {
                const fpayUrl = this.fpayService.getFpayApiUrl() || 'https://api-prod.f-pay.app';
                const authCode = crypto.randomBytes(32).toString('hex');
                const clientId = authDto.clientId || 'web-client';
                const callbackUrl = process.env.OAUTH_CALLBACK_URL || `${fpayUrl}/oauth/callback`;

                const redirectUrl = new URL(`${fpayUrl}/oauth/login`);
                redirectUrl.searchParams.set('client_id', clientId);
                redirectUrl.searchParams.set('code', authCode);
                redirectUrl.searchParams.set('system_user_id', systemUserId);
                redirectUrl.searchParams.set('redirect_uri', callbackUrl);

                this.logger.log(`🔗 URL OAuth FPay (OTP): ${redirectUrl.toString()}`);

                return res.json({
                    status: 'success',
                    message: 'Code OTP envoyé avec succès. Veuillez vous connecter sur FPay.',
                    requiresOtp: true,
                    url: redirectUrl.toString(),
                    openInBrowser: redirectUrl.toString(),
                    systemUserId: systemUserId,
                });
            }

            return result;

        } catch (error) {
            this.logger.error(`❌ Erreur: ${error.message}`);
            return res.status(400).json({
                status: 'error',
                message: error.message || 'Erreur lors de l\'authentification',
            });
        }
    }

    @Post('unlink-user')
    @UseGuards(AuthentificationGuard)
    @HttpCode(HttpStatus.OK)
    @ApiBearerAuth()
    @ApiOperation({
        summary: 'Délier le compte FPay',
        description: 'Délie le compte FPay de l\'utilisateur connecté'
    })
    @ApiResponse({
        status: 200,
        description: 'Compte délié avec succès',
        schema: {
            example: {
                success: true,
                message: 'Compte FPay délié avec succès'
            }
        }
    })
    @ApiResponse({ status: 400, description: 'Compte déjà délié ou utilisateur non trouvé' })
    @ApiResponse({ status: 401, description: 'Non autorisé' })
    async unlinkUser(
        @CurrentUser() user: UserEntity,
        @Res() res: Response,
    ): Promise<any> {
        try {
            const systemUserId = user?.id;

            if (!systemUserId) {
                this.logger.error('❌ Utilisateur non authentifié');
                return res.status(401).json({
                    success: false,
                    message: 'Utilisateur non authentifié',
                });
            }

            this.logger.log(`🔓 Utilisateur ${systemUserId} demande la déliaison`);

            const result = await this.fpayService.unlinkFpayUser(systemUserId);

            return res.status(200).json(result);

        } catch (error) {
            this.logger.error(`❌ Erreur lors de la déliaison: ${error.message}`);

            if (error.status === HttpStatus.NOT_FOUND) {
                return res.status(404).json({
                    success: false,
                    message: 'Utilisateur non trouvé',
                });
            }

            if (error.status === HttpStatus.BAD_REQUEST) {
                return res.status(400).json({
                    success: false,
                    message: error.message,
                });
            }

            return res.status(500).json({
                success: false,
                message: error.message || 'Erreur lors de la déliaison du compte',
            });
        }
    }

    // ============================================================
    // 4. PAIEMENT
    // ============================================================
    @Post('pay')
    @UseGuards(AuthentificationGuard)
    @HttpCode(HttpStatus.OK)
    @ApiBearerAuth()
    async makePayment(
        @Body() paymentDto: FpayPaymentDto,
        @CurrentUser() user: UserEntity,
    ): Promise<FpayResponse<PaymentResponseDto>> {
        try {
            if (!user) {
                throw new HttpException('Utilisateur non authentifié', HttpStatus.UNAUTHORIZED);
            }

            return await this.fpayService.makePayment(paymentDto, user);

        } catch (error) {
            this.logger.error(`❌ Erreur paiement: ${error.message}`);
            if (error instanceof HttpException) {
                throw error;
            }
            throw new HttpException(
                {
                    status: 'error',
                    message: error.message || 'Erreur lors du paiement',
                },
                HttpStatus.BAD_REQUEST,
            );
        }
    }

    @Post('pay/mobile-money')
    @UseGuards(AuthentificationGuard)
    @HttpCode(HttpStatus.OK)
    @ApiBearerAuth()
    @ApiOperation({
        summary: 'Paiement via Mobile Money',
        description: 'Effectue un paiement via Mobile Money en utilisant l\'API Key'
    })
    async payWithMobileMoney(
        @Body() body: {
            amount: number;
            currency?: string;
            description?: string;
            paymentMethod?: string;
        },
        @CurrentUser() user: UserEntity,
        @Ip() ipAddress: string,
        @Headers('lang') langHeader?: string,
    ): Promise<any> {
        // 🚫 Retiré (28/12/2026) : cette route enregistrait un paiement Mobile Money directement dans F-Pay
        //    (crédit du compte Favor Help) sans aucun paiement réel. Les paiements Mobile Money passent par PawaPay.
        throw new HttpException(
            { status: 'error', message: "Route désactivée : le paiement Mobile Money se fait par PawaPay." },
            HttpStatus.GONE,
        );
    }

    // ============================================================
    // 5. ENVOI (désactivé — compte LOGISTIQUE retiré le 29/12/2026)
    // ============================================================
    @Post('send')
    @UseGuards(AuthentificationGuard)
    @HttpCode(HttpStatus.OK)
    @ApiBearerAuth()
    @ApiOperation({
        summary: 'Effectuer un envoi FPAY',
        description: 'Effectue un envoi depuis le portefeuille du client vers le destinataire'
    })
    @ApiResponse({
        status: 200,
        description: 'Envoi effectué avec succès',
        type: Object
    })
    @ApiResponse({ status: 400, description: 'Données invalides' })
    @ApiResponse({ status: 401, description: 'Non autorisé' })
    @ApiResponse({ status: 402, description: 'Fonds insuffisants' })
    @ApiResponse({ status: 404, description: 'Client ou destinataire introuvable' })
    async makeSend(
        @Body() sendDto: FpaySendDto,
        @CurrentUser() user: UserEntity
    ): Promise<FpayResponse<PaymentResponseDto>> {
        // 🚫 Retiré (28/12/2026) : tout compte connecté pouvait envoyer de l'argent du compte FAVOR LOGISTIQUE
        //    vers n'importe quel compte F-Pay lié.
        throw new HttpException(
            { status: 'error', message: 'Route désactivée.' },
            HttpStatus.GONE,
        );
    }

    // ============================================================
    // 6. WALLET BALANCE & TRANSACTIONS
    // ============================================================
    @Get('wallet/balance-transactions')
    @UseGuards(AuthentificationGuard)
    @ApiBearerAuth()
    @ApiOperation({
        summary: 'Récupérer la balance et les transactions du wallet',
        description: 'Récupère la balance et les transactions du wallet par défaut de l\'utilisateur connecté'
    })
    async getWalletBalanceAndTransactions(
        @CurrentUser() user: UserEntity,
        @Query('page') page?: string,
        @Query('limit') limit?: string,
        @Query('startDate') startDate?: string,
        @Query('endDate') endDate?: string,
        @Query('type') type?: string,
        @Query('status') status?: string,
        @Query('movement') movement?: string,
        @Query('search') search?: string,
        @Query('walletId') walletId?: string,
    ) {
        if (!user) {
            throw new HttpException('Utilisateur non authentifié', HttpStatus.UNAUTHORIZED);
        }

        if (!user.userIdFpay || !user.isLink) {
            throw new HttpException(
                'Vous devez d\'abord lier votre compte FPay pour accéder à vos transactions. Utilisez /fpay/open pour vous connecter.',
                HttpStatus.BAD_REQUEST,
            );
        }

        this.logger.log(`📊 Récupération balance/transactions pour l'utilisateur: ${user.id} (FPay ID: ${user.userIdFpay})`);

        const pageNum = page ? parseInt(page, 10) : 1;
        const limitNum = limit ? parseInt(limit, 10) : 10;

        const result = await this.fpayService.getWalletBalanceAndTransactions(
            user.userIdFpay,
            pageNum,
            limitNum,
            startDate,
            endDate,
            type,
            status,
            movement,
            search,
            walletId
        );

        return result;
    }

    @Get('open')
    @UseGuards(AuthentificationGuard)
    @ApiBearerAuth()
    @ApiOperation({
        summary: 'Ouvrir la page OAuth FPay',
        description: 'Génère l\'URL de redirection vers la page de connexion FPay'
    })
    async openOAuthPage(
        @Res() res: Response,
        @CurrentUser() user: UserEntity,
        @Query('client_token') clientToken?: string,
        @Query('amount') amount?: string,
        @Query('currency') currency?: string,
        @Query('description') description?: string,
        @Query('redirect_uri') redirectUri?: string,
    ) {
        try {
            if (!user) {
                throw new HttpException('Utilisateur non authentifié', HttpStatus.UNAUTHORIZED);
            }

            const fpayUrl = this.fpayService.getFpayApiUrl() || 'https://api-prod.f-pay.app';
            const appUrl = process.env.APP_URL || 'http://localhost:3000';
            const authCode = crypto.randomBytes(32).toString('hex');

            const finalClientId = clientToken ? 'web-client' : 'web-client';

            let callbackUrl = redirectUri;
            if (!callbackUrl) {
                if (clientToken && clientToken.includes('mobile')) {
                    callbackUrl = process.env.MOBILE_CALLBACK_URL || 'fpay://callback';
                } else {
                    callbackUrl = `${appUrl}/oauth/callback`;
                }
            }

            const redirectUrl = new URL(`${fpayUrl}/oauth/login`);

            if (clientToken) {
                redirectUrl.searchParams.set('client_token', clientToken);
            } else {
                redirectUrl.searchParams.set('client_id', finalClientId);
            }

            redirectUrl.searchParams.set('code', authCode);
            redirectUrl.searchParams.set('system_user_id', user.id);
            redirectUrl.searchParams.set('redirect_uri', callbackUrl);

            if (amount) {
                redirectUrl.searchParams.set('amount', amount);
            }
            if (currency) {
                redirectUrl.searchParams.set('currency', currency);
            }
            if (description) {
                redirectUrl.searchParams.set('description', description);
            }

            // 🔒 URL journalisée sans la valeur du client_token
            const safeUrl = new URL(redirectUrl.toString());
            if (safeUrl.searchParams.has('client_token')) safeUrl.searchParams.set('client_token', '***');
            this.logger.log(`🔗 URL OAuth FPay (client_token: ${clientToken ? '✅' : '❌'}): ${safeUrl.toString()}`);

            return res.json({
                status: 'success',
                message: 'Page OAuth FPay',
                url: redirectUrl.toString(),
                openInBrowser: redirectUrl.toString(),
                client_token: clientToken || null,
                redirect_uri: callbackUrl,
            });

        } catch (error) {
            this.logger.error(`❌ Erreur: ${error.message}`);
            throw new HttpException(
                error.message || 'Erreur lors de l\'ouverture de la page OAuth',
                HttpStatus.INTERNAL_SERVER_ERROR
            );
        }
    }

    // ============================================================
    // 7. PROCESSUS COMPLET
    // ============================================================
    @Post('process-full-payment')
    @UseGuards(AuthentificationGuard)
    @HttpCode(HttpStatus.OK)
    @ApiBearerAuth()
    @ApiOperation({
        summary: 'Processus complet de paiement FPAY',
        description: 'Authentifie l\'utilisateur et effectue le paiement'
    })
    @ApiResponse({
        status: 200,
        description: 'Paiement complet réussi',
        type: Object
    })
    async processFullPayment(
        @Body() body: {
            auth: AuthLoginDto;
            payment: FpayPaymentDto;
        },
        @CurrentUser() user: UserEntity
    ): Promise<{
        auth: any;
        payment: FpayResponse<PaymentResponseDto>;
    }> {
        return this.fpayService.processFullPayment(body.auth, body.payment, user);
    }

    @Get('wallet/transactions/:transactionId')
    @UseGuards(AuthentificationGuard)
    @ApiBearerAuth()
    async getTransactionById(
        @Param('transactionId') transactionId: string,
        @CurrentUser() user: UserEntity,
    ): Promise<any> {
        if (!user) {
            throw new HttpException('Utilisateur non authentifié', HttpStatus.UNAUTHORIZED);
        }

        if (!user.userIdFpay || !user.isLink) {
            throw new HttpException(
                'Vous devez d\'abord lier votre compte FPay pour accéder à vos transactions.',
                HttpStatus.BAD_REQUEST,
            );
        }

        return this.fpayService.getTransactionById(transactionId);
    }

    // ============================================================
    // ✅ RETRAIT F-PAY → MOBILE MONEY, PROTÉGÉ PAR OTP F-PAY (pas de PIN) — 2 étapes
    //   1. POST /fpay/cashout/request  { amount, provider, phone, walletId? } → code SMS (rien n'est débité)
    //   2. POST /fpay/cashout/confirm  { requestId, otpCode }                → retrait exécuté
    //   Compte F-Pay déjà lié : pas de token F-Pay, on utilise users.userIdFpay du client connecté.
    //   ⚠️ Seul le portefeuille F-Pay du CLIENT connecté peut être débité.
    // ============================================================
    private assertFpayLinked(user: UserEntity) {
        if (!user) throw new HttpException('Utilisateur non authentifié', HttpStatus.UNAUTHORIZED);
        if (!user.userIdFpay || !user.isLink) {
            throw new HttpException(
                {
                    status: 'error',
                    message: 'Vous devez d\'abord lier votre compte FPay pour faire un retrait. Utilisez /fpay/open pour vous connecter.',
                    requiresLink: true,
                },
                HttpStatus.BAD_REQUEST,
            );
        }
    }

    private cashoutLang(acceptLanguage?: string, langHeader?: string): string {
        const lang = String(langHeader || acceptLanguage || 'fr').split(',')[0].slice(0, 2).toLowerCase();
        return ['fr', 'en', 'sw', 'es', 'ar'].includes(lang) ? lang : 'fr';
    }

    @Post('cashout/request')
    @UseGuards(AuthentificationGuard)
    @HttpCode(HttpStatus.OK)
    @ApiBearerAuth()
    @ApiOperation({ summary: 'Retrait F-Pay — étape 1 : demande, F-Pay envoie un code par SMS' })
    async cashoutRequest(
        @Body() dto: FpayCashoutRequestDto,
        @CurrentUser() user: UserEntity,
        @Headers('accept-language') acceptLanguage?: string,
        @Headers('lang') langHeader?: string,
    ) {
        this.assertFpayLinked(user);
        const lang = this.cashoutLang(acceptLanguage, langHeader);
        // ✅ Seulement le portefeuille du client : le wallet choisi doit être l'un des siens
        if (dto.walletId) {
            const wallets = await this.fpayService.userFpayWallets(user.userIdFpay!).catch((): { id: string }[] => []);
            if (wallets.length && !wallets.some((w) => w.id === dto.walletId)) {
                throw new HttpException('Ce portefeuille ne vous appartient pas', HttpStatus.FORBIDDEN);
            }
        }
        this.logger.log(`💸 Retrait F-Pay demandé par ${user.id} (FPay ${user.userIdFpay}) : ${dto.amount}`);
        return this.fpayService.cashoutRequest({
            amount: dto.amount,
            provider: dto.provider,
            phone: dto.phone,
            walletId: dto.walletId,
            userIdFpay: user.userIdFpay!,
            requestId: crypto.randomUUID(),
            lang,
        });
    }

    @Post('cashout/confirm')
    @UseGuards(AuthentificationGuard)
    @HttpCode(HttpStatus.OK)
    @ApiBearerAuth()
    @ApiOperation({ summary: 'Retrait F-Pay — étape 2 : code à 4 chiffres reçu par SMS → retrait exécuté' })
    async cashoutConfirm(
        @Body() dto: FpayCashoutConfirmDto,
        @CurrentUser() user: UserEntity,
        @Headers('accept-language') acceptLanguage?: string,
        @Headers('lang') langHeader?: string,
    ) {
        this.assertFpayLinked(user);
        this.logger.log(`🔐 Retrait F-Pay ${dto.requestId} confirmé par OTP (user ${user.id})`);
        return this.fpayService.cashoutConfirm({
            requestId: dto.requestId,
            otpCode: dto.otpCode,
            userIdFpay: user.userIdFpay!,
            lang: this.cashoutLang(acceptLanguage, langHeader),
        });
    }

    // ============================================================
    // 8. DEMANDE DE DEPÔT
    // ============================================================
    @Post('deposit/request')
    @UseGuards(AuthentificationGuard)
    @HttpCode(HttpStatus.OK)
    @ApiBearerAuth()
    @ApiOperation({
        summary: 'Demande de dépôt',
        description: 'Crée une transaction de dépôt en attente de validation'
    })
    @ApiResponse({
        status: 200,
        description: 'Demande de dépôt enregistrée avec succès',
    })
    @ApiResponse({ status: 400, description: 'Données invalides' })
    @ApiResponse({ status: 401, description: 'Non autorisé' })
    async requestDeposit(
        @CurrentUser() user: UserEntity,
        @Body() body: {
            amount: number;
            currency: string;
            otpCode?: string;
        },
        @Ip() ipAddress: string,
        @Headers('lang') langHeader?: string,
    ): Promise<any> {
        try {
            if (!user) {
                throw new HttpException(
                    'Utilisateur non authentifié',
                    HttpStatus.UNAUTHORIZED,
                );
            }

            if (!body.amount || body.amount <= 0) {
                throw new HttpException(
                    'Le montant doit être supérieur à 0',
                    HttpStatus.BAD_REQUEST,
                );
            }

            if (!body.currency) {
                throw new HttpException(
                    'La devise est obligatoire',
                    HttpStatus.BAD_REQUEST,
                );
            }

            const lang = langHeader || 'fr';
            const currency = body.currency.toUpperCase();

            if (!user.userIdFpay) {
                this.logger.warn(`⚠️ L'utilisateur ${user.id} n'a pas de compte FPay lié`);

                throw new HttpException(
                    {
                        status: 'error',
                        message: 'Vous devez d\'abord lier votre compte FPay pour effectuer un dépôt',
                        requiresLink: true,
                    },
                    HttpStatus.BAD_REQUEST,
                );
            }

            this.logger.log(`🔍 Vérification des points de parrainage pour l'utilisateur ${user.id} en ${currency}`);

            const referralPoints = await this.usersService.getReferralPoints(user.id, lang);

            if (!referralPoints || !referralPoints.data) {
                this.logger.error(`❌ Erreur: getReferralPoints a retourné: ${JSON.stringify(referralPoints)}`);
                throw new HttpException(
                    'Impossible de récupérer les points de parrainage',
                    HttpStatus.INTERNAL_SERVER_ERROR,
                );
            }

            const rewardsByCurrency = referralPoints.data.rewardsByCurrency || [];

            this.logger.log(`📊 Points de parrainage trouvés: ${JSON.stringify(rewardsByCurrency)}`);

            if (rewardsByCurrency.length === 0) {
                this.logger.warn(`❌ Aucun point de parrainage trouvé pour l'utilisateur ${user.id}`);
                throw new HttpException(
                    {
                        status: 'error',
                        message: 'Vous n\'avez pas encore de points de parrainage. Commencez à parrainer pour gagner des points.',
                        availableCurrencies: [],
                    },
                    HttpStatus.BAD_REQUEST,
                );
            }

            const pointsInCurrency = rewardsByCurrency.find(
                (r: any) => r.currency === currency
            );

            if (!pointsInCurrency || pointsInCurrency.amount <= 0) {
                const availableCurrenciesList = rewardsByCurrency.map((r: any) => `${r.currency} (${r.amount.toFixed(2)})`).join(', ') || 'Aucune';

                this.logger.warn(`❌ Aucun point en ${currency}. Devises disponibles: ${availableCurrenciesList}`);

                throw new HttpException(
                    {
                        status: 'error',
                        message: `Vous n'avez pas de points de parrainage en ${currency}. Devises disponibles: ${availableCurrenciesList}`,
                        availableCurrencies: rewardsByCurrency,
                    },
                    HttpStatus.BAD_REQUEST,
                );
            }

            if (pointsInCurrency.amount < body.amount) {
                this.logger.warn(`❌ Points insuffisants en ${currency}: ${pointsInCurrency.amount} < ${body.amount}`);

                throw new HttpException(
                    {
                        status: 'error',
                        message: `Points insuffisants en ${currency}. Disponible: ${pointsInCurrency.amount.toFixed(2)} ${currency}, Demandé: ${body.amount} ${currency}`,
                        available: pointsInCurrency.amount,
                        requested: body.amount,
                        currency: currency,
                    },
                    HttpStatus.BAD_REQUEST,
                );
            }

            this.logger.log(`✅ Points de parrainage vérifiés: ${pointsInCurrency.amount} ${currency} disponibles`);

            this.logger.log(`📤 Demande de dépôt: ${body.amount} ${currency} pour l'utilisateur ${user.id} (FPay ID: ${user.userIdFpay})`);
            this.logger.log(`📤 OTP fourni: ${body.otpCode ? '✅' : '❌'}`);

            return await this.fpayService.requestDepositWithOtp({
                userId: user.userIdFpay,
                systemUserId: user.id,
                amount: body.amount,
                currency: currency,
                otpCode: body.otpCode,
            }, lang);

        } catch (error) {
            this.logger.error(`❌ Erreur demande de dépôt: ${error.message}`);
            if (error instanceof HttpException) {
                throw error;
            }
            throw new HttpException(
                {
                    status: 'error',
                    message: error.message || 'Erreur lors de la demande de dépôt',
                },
                HttpStatus.BAD_REQUEST,
            );
        }
    }

    // ============================================================
    // 📉 DIMINUER LES POINTS DE PARRAINAGE
    // ============================================================
    @Post('deposit/decrease-points')
    @HttpCode(HttpStatus.OK)
    @ApiBearerAuth()
    @ApiOperation({
        summary: 'Diminuer les points de parrainage',
        description: 'Diminue les points de parrainage d\'un utilisateur selon la devise et le montant'
    })
    async decreasePoints(
        @CurrentUser() user: UserEntity,
        @Body() body: { amount: number; currency: string },
    ) {
        if (!user) {
            throw new HttpException(
                'Utilisateur non authentifié',
                HttpStatus.UNAUTHORIZED,
            );
        }

        if (!body.amount || body.amount <= 0) {
            throw new HttpException(
                'Le montant doit être supérieur à 0',
                HttpStatus.BAD_REQUEST,
            );
        }

        if (!body.currency) {
            throw new HttpException(
                'La devise est obligatoire',
                HttpStatus.BAD_REQUEST,
            );
        }

        this.logger.log(
            `📉 Diminution des points: ${body.amount} ${body.currency} pour l'utilisateur ${user.id}`,
        );

        // TODO: implémenter la logique métier si nécessaire
        // Exemple : await this.usersService.decreaseReferralPoints(user.id, body.amount, body.currency);

        return {
            status: 'success',
            message: `Points diminués de ${body.amount} ${body.currency}`,
            data: {
                userId: user.id,
                amount: body.amount,
                currency: body.currency,
            },
        };
    }

    // ============================================================
    // ✅ TRANSACTIONS EN ATTENTE
    // ============================================================
    @Get('wallet/pending-transactions')
    @UseGuards(AuthentificationGuard)
    @ApiBearerAuth()
    @ApiOperation({
        summary: 'Récupérer les transactions en attente',
        description: 'Récupère les transactions en attente de l\'utilisateur connecté'
    })
    async getPendingTransactions(
        @CurrentUser() user: UserEntity,
        @Query('type') type?: string,
    ) {
        if (!user) {
            throw new HttpException(
                'Utilisateur non authentifié',
                HttpStatus.UNAUTHORIZED,
            );
        }

        if (!user.userIdFpay || !user.isLink) {
            throw new HttpException(
                'Compte FPay non lié',
                HttpStatus.BAD_REQUEST,
            );
        }

        return this.fpayService.getLastPendingTransaction(
            user.userIdFpay,
            type as any,
        );
    }
}
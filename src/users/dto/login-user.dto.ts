import { IsIn, IsNotEmpty, IsOptional, IsString, Validate } from 'class-validator';
import {
  ValidatorConstraint,
  ValidatorConstraintInterface,
  ValidationArguments,
} from 'class-validator';
import * as validator from 'validator';
import { phoneDigits, phoneMatchVariants } from '../utility/helpers/phone.util';

@ValidatorConstraint({ name: 'isEmailOrPhone', async: false })
export class IsEmailOrPhoneConstraint implements ValidatorConstraintInterface {
  validate(value: string, args: ValidationArguments) {
    if (!value || typeof value !== 'string') return false;
    if (validator.isEmail(value)) return true;
    if (validator.isMobilePhone(value, 'any')) return true;

    // 🇧🇯 Bénin : le nouveau format « 01 » (22901XXXXXXXX, 13 chiffres) n'est pas
    //    reconnu par isMobilePhone, alors que l'ancien (229XXXXXXXX, 11 chiffres) l'est.
    //    On accepte explicitement les deux longueurs, + un filet via les variantes connues.
    const d = phoneDigits(value);
    if (d.startsWith('229') && (d.length === 11 || d.length === 13)) return true;
    return phoneMatchVariants(value).some((v) => validator.isMobilePhone(v, 'any'));
  }

  defaultMessage(args: ValidationArguments) {
    return 'Le champ doit être une adresse e-mail valide ou un numéro de téléphone valide';
  }
}

export class LoginUserDto {
  @IsNotEmpty({
    message: 'Veuillez fournir un email ou un numéro de téléphone',
  })
  @IsString()
  @Validate(IsEmailOrPhoneConstraint)
  email: string; // reste email pour la compatibilité existante

  @IsNotEmpty({ message: 'Le mot de passe ne peut pas être vide' })
  @IsString()
  password: string;

  @IsOptional()
  @IsString()
  fcmToken?: string;

  /** 🛡️ Double authentification admin : code à 6 chiffres de l'application d'authentification */
  @IsOptional()
  @IsString()
  totpCode?: string;

  /** 🛡️ Première activation de la double authentification : code reçu par e-mail */
  @IsOptional()
  @IsString()
  setupCode?: string;

  
}

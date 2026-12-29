import { IsNotEmpty, IsString, Matches, Validate } from 'class-validator';
import {
  ValidatorConstraint,
  ValidatorConstraintInterface,
  ValidationArguments,
} from 'class-validator';
import * as validator from 'validator';
import { phoneDigits, phoneMatchVariants } from '../../users/utility/helpers/phone.util';

@ValidatorConstraint({ name: 'isEmailOrPhone', async: false })
export class IsEmailOrPhoneConstraint implements ValidatorConstraintInterface {
  validate(value: string, args: ValidationArguments) {
    if (!value || typeof value !== 'string') return false;
    if (validator.isEmail(value)) return true;
    if (validator.isMobilePhone(value, 'any')) return true;
    // 🇧🇯 Bénin : accepter l'ancien (229+8=11) ET le nouveau format « 01 » (22901+8=13).
    const d = phoneDigits(value);
    if (d.startsWith('229') && (d.length === 11 || d.length === 13)) return true;
    return phoneMatchVariants(value).some((v) => validator.isMobilePhone(v, 'any'));
  }

  defaultMessage(args: ValidationArguments) {
    return 'Le champ doit être une adresse e-mail valide ou un numéro de téléphone valide';
  }
}

export class ResetPasswordDto {
  @IsNotEmpty({ message: 'Veuillez fournir un email ou un numéro de téléphone' })
  @IsString()
  @Validate(IsEmailOrPhoneConstraint)
  email: string; // reste email pour la compatibilité existante

  @IsNotEmpty({ message: 'Le code OTP est requis.' })
  otpCode: string;

  @IsNotEmpty({ message: 'Le mot de passe est requis.' })
  @Matches(/(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])/, {
    message:
      'Le mot de passe doit contenir au moins une majuscule, une minuscule et un chiffre.',
  })
  password: string;
}

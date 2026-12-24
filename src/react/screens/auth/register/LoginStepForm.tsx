import type { FC } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { FormProvider, useForm } from 'react-hook-form';
import { When } from 'react-if';
import { registerErrorMessage } from '@/api/errors';
import { PasswordField } from '@/react/components/form/PasswordField';
import { TextField } from '@/react/components/form/TextField';
import { Alert } from '@/react/components/ui/alert';
import { Button } from '@/react/components/ui/button';
import { useStartRegistration } from '@/react/hooks/useAuth';
import { emptyRegisterLogin, registerLoginSchema, type RegisterLoginValues } from '@/schemas/auth';
import { GenderField } from './GenderField';

/**
 * "New servant", step 1: the gender (it picks the section, and switching it reloads the page, so it comes before the login), the email
 * and the password. "التالي" makes the login; step 2 then reads the servants list, which only a signed-in login may read.
 */
export const LoginStepForm: FC = () => {
  const start = useStartRegistration();
  const form = useForm<RegisterLoginValues>({ resolver: zodResolver(registerLoginSchema), defaultValues: emptyRegisterLogin });
  const submit = form.handleSubmit((values) => start.mutate(values));

  return (
    <FormProvider {...form}>
      <form className="tw:flex tw:flex-col tw:gap-4" onSubmit={submit} noValidate>
        <GenderField />
        <TextField name="email" label="البريد الإلكتروني *" type="email" dir="ltr" placeholder="example@gmail.com" autoComplete="email" />
        <PasswordField name="password" label="كلمة المرور *" placeholder="6 أحرف على الأقل" autoComplete="new-password" />
        <Button type="submit" size="lg" className="tw:w-full" loading={start.isPending}>{start.isPending ? 'جاري التحميل…' : 'التالي ←'}</Button>
        <When condition={start.isError}>
          <Alert onDismiss={start.reset}>{registerErrorMessage(start.error)}</Alert>
        </When>
      </form>
    </FormProvider>
  );
};

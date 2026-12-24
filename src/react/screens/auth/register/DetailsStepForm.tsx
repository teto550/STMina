import type { FC } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { FormProvider, useForm } from 'react-hook-form';
import { When } from 'react-if';
import { registerErrorMessage } from '@/api/errors';
import { Alert } from '@/react/components/ui/alert';
import { Button } from '@/react/components/ui/button';
import { useCancelRegistration, type useRegister } from '@/react/hooks/useAuth';
import { emptyRegister, registerSchema, type RegisterValues } from '@/schemas/auth';
import { ClassAndNameFields } from './ClassAndNameFields';
import { ContactFields } from './ContactFields';
import { StudyFields } from './StudyFields';
import { toRegisterInput } from './to-input';

type DetailsStepFormProps = {
  /** the request of step 2; it lives in the wrapper, which shows the confirmation once step 1 is back on screen */
  register: ReturnType<typeof useRegister>;
};

/** "New servant", step 2 (the login of step 1 is signed in): the class and the name from the servants list, and the servant's details. */
export const DetailsStepForm: FC<DetailsStepFormProps> = ({ register }) => {
  const cancel = useCancelRegistration();
  const form = useForm<RegisterValues>({ resolver: zodResolver(registerSchema), defaultValues: emptyRegister });
  const submit = form.handleSubmit((values) => register.mutate(toRegisterInput(values)));

  return (
    <FormProvider {...form}>
      <form className="tw:flex tw:flex-col tw:gap-4" onSubmit={submit} noValidate>
        <ClassAndNameFields />
        <ContactFields />
        <StudyFields />
        <Button type="submit" size="lg" className="tw:w-full" loading={register.isPending}>{register.isPending ? 'جاري الإرسال…' : '📨 طلب تسجيل'}</Button>
        <Button type="button" variant="ghost" disabled={register.isPending} loading={cancel.isPending} onClick={() => cancel.mutate()}>→ رجوع</Button>
        <When condition={register.isError}>
          <Alert onDismiss={register.reset}>{registerErrorMessage(register.error)}</Alert>
        </When>
      </form>
    </FormProvider>
  );
};

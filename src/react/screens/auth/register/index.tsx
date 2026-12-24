import type { FC } from 'react';
import { Case, Switch, When } from 'react-if';
import { SECTION } from '@/core/section';
import { Alert } from '@/react/components/ui/alert';
import { useRegister, useRegistrationOpen } from '@/react/hooks/useAuth';
import type { Section } from '@/types/access';
import { DetailsStepForm } from './DetailsStepForm';
import { LoginStepForm } from './LoginStepForm';

/** The two steps of "new servant". */
enum RegisterStep {
  /** the gender, the email and the password: makes the login */
  Login = 'login',
  /** with that login signed in: the class, the name from the servants list and the details */
  Details = 'details',
}

/**
 * "New servant", in two steps (2026-12-24): the servants list is no longer readable by anyone on the internet, only by a signed-in login,
 * so the login is made first and the name is picked after. Each step is its own form (its own validation and request).
 */
export const RegisterForm: FC = () => {
  const register = useRegister(SECTION as Section);
  const step = useRegistrationOpen() ? RegisterStep.Details : RegisterStep.Login;

  return (
    <div className="tw:flex tw:flex-col tw:gap-4">
      <Switch>
        <Case condition={step === RegisterStep.Login}>
          <LoginStepForm />
        </Case>
        <Case condition={step === RegisterStep.Details}>
          <DetailsStepForm register={register} />
        </Case>
      </Switch>
      <When condition={step === RegisterStep.Login && register.isSuccess}>
        <Alert tone="success" onDismiss={register.reset}>
          تم إرسال طلبك للأدمن<br /><span className="tw:text-xs tw:text-dim">انتظر موافقة الأدمن عشان تقدر تدخل</span>
        </Alert>
      </When>
    </div>
  );
};

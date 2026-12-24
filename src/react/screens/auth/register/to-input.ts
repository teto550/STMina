import type { RegisterInput } from '@/api/auth';
import { cleanPhones } from '@/schemas/common';
import { NO_CLASS, type RegisterValues } from '@/schemas/auth';

/** The registration form's values (step 2), as the API wants them: trimmed, blank phone rows gone, college/university only for students, "no class" as an empty class. */
export function toRegisterInput(v: RegisterValues): RegisterInput {
  const student = v.status === 'student';
  return {
    grade: v.grade === NO_CLASS ? '' : v.grade, name: v.name.trim(), phones: cleanPhones(v.phones), address: v.address.trim(), dob: v.dob,
    graduated: v.status === 'graduated', college: student ? v.college.trim() : '', university: student ? v.university : '',
  };
}

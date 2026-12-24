// Everything about signing in, as React Query hooks. The functions that do the work are plain ones in src/api/ (no React in them);
// each hook adds what a screen needs: `isPending` (show a loader), `error` (show a message), and `data`.
//
//   const login = useLogin();
//   login.mutate({ email, password });            login.isPending / login.error / login.reset()
import {useEffect, useState} from 'react';
import {useIsMutating, useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import type {User} from 'firebase/auth';
import {loadAccountDecision} from '@/api/account';
import {registerServant, sendPasswordReset, signIn, signOutUser, startRegistration, subscribeAuth, type RegisterInput, type RegisterLogin} from '@/api/auth';
import type {Section} from '@/types/access';
import type {LoginValues} from '@/schemas/auth';

export const authKeys = {
    account: (uid: string) => ['auth', 'account', uid] as const,
    register: ['auth', 'register'] as const,
    /** "new servant", step 1 (the login); it starts with `register`, so it counts as registering too */
    registerLogin: ['auth', 'register', 'login'] as const,
    /** true between the two steps of "new servant": the login of step 1 is signed in, step 2 is not sent yet */
    registrationOpen: ['auth', 'registration-open'] as const,
};

export type AuthUserState =
    | { status: 'loading'; user: null }
    | { status: 'signed-out'; user: null }
    | { status: 'signed-in'; user: User };

/** Who is signed in right now. `loading` until Firebase has said (a returning visitor is restored from the device). */
export function useAuthUser(): AuthUserState {
    const [state, setState] = useState<AuthUserState>({status: 'loading', user: null});
    useEffect(() => subscribeAuth((user) => setState(user ? {status: 'signed-in', user} : {
        status: 'signed-out',
        user: null
    })), []);
    return state;
}

/**
 * May the signed-in person use the app? `data` is the decision (see AccountDecision), `isLoading` while it is being worked out,
 * `isError` when the account could not be read at all (offline with nothing cached is NOT an error: it is the "unregistered" decision).
 * It is worked out once per sign-in and never refreshed by itself, so it costs one read.
 */
export function useAccount(user: User | null, enabled = true) {
    return useQuery({
        queryKey: authKeys.account(user?.uid ?? 'none'),
        queryFn: () => loadAccountDecision(user as User),
        enabled: !!user && enabled,
        staleTime: Infinity,
        gcTime: 0,
        retry: false,
    });
}

export function useLogin() {
    const client = useQueryClient();
    return useMutation({
        mutationFn: ({email, password}: LoginValues) => signIn(email, password),
        // a login from the "دخول" tab in the middle of a sign-up replaces the new login: the sign-up is over, the account is checked
        onSuccess: () => client.setQueryData(authKeys.registrationOpen, false),
    });
}

/** "نسيت كلمة المرور": sends the reset email. */
export function useSendPasswordReset() {
    return useMutation({mutationFn: (email: string) => sendPasswordReset(email)});
}

export function useLogout() {
    return useMutation({mutationFn: signOutUser});
}

/**
 * Is the person between the two steps of "new servant" (signed in with the new login, step 2 not sent yet)? Kept in the React Query
 * cache, so the sign-in screen and the form read the same value.
 */
export function useRegistrationOpen(): boolean {
    const {data} = useQuery({
        queryKey: authKeys.registrationOpen,
        queryFn: () => false,
        initialData: false,
        staleTime: Infinity,
        gcTime: Infinity,
    });
    return data;
}

/** "New servant", step 1: makes the login (signed in) and opens step 2. */
export function useStartRegistration() {
    const client = useQueryClient();
    return useMutation({
        mutationKey: authKeys.registerLogin,
        mutationFn: (login: RegisterLogin) => startRegistration(login),
        onSuccess: () => client.setQueryData(authKeys.registrationOpen, true),
    });
}

/** "New servant", step 2. `section` is the section this device is set to (it decides gender and the list of classes). */
export function useRegister(section: Section) {
    const client = useQueryClient();
    return useMutation({
        mutationKey: authKeys.register,
        mutationFn: (input: RegisterInput) => registerServant(input, section),
        onSuccess: () => client.setQueryData(authKeys.registrationOpen, false),
    });
}

/** "رجوع" in step 2: signs the new login out again and goes back to step 1. */
export function useCancelRegistration() {
    const client = useQueryClient();
    return useMutation({
        mutationFn: signOutUser,
        onSettled: () => client.setQueryData(authKeys.registrationOpen, false),
    });
}

/**
 * Is a registration going on, from anywhere? (Step 1 signs the new person in; the sign-in screen must not treat that as a login, neither
 * while a step is being sent nor in between the two steps.)
 */
export function useIsRegistering(): boolean {
    const sending = useIsMutating({mutationKey: authKeys.register}) > 0;
    const open = useRegistrationOpen();
    return sending || open;
}

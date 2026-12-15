import type {
    ProcessProtection,
    WindowsHello,
    WindowsSecurity,
    WindowsTpm
} from '../../../../src/main/plugins/windows-security';

// calls through at the time of the call: a spy put on either fake afterwards is still what runs
export const fakeWindowsSecurityOf = (
    hello: WindowsHello & ProcessProtection,
    tpm: WindowsTpm
): WindowsSecurity => ({
    isSupported: () => hello.isSupported(),
    sign: (...parameters) => hello.sign(...parameters),
    readKeyBacking: credentialName => hello.readKeyBacking(credentialName),
    verifyPresence: (...parameters) => hello.verifyPresence(...parameters),
    deleteCredential: credentialName => hello.deleteCredential(credentialName),
    protectProcess: processId => hello.protectProcess(processId),
    openTpm: () => tpm.openTpm(),
    submitTpmCommand: (...parameters) => tpm.submitTpmCommand(...parameters),
    closeTpm: context => tpm.closeTpm(context)
});

package com.retium.field;

import java.util.Arrays;

final class WhisperAudio {
    private static final int SAMPLE_RATE = 16000;
    private static final int PHASES = 64;
    private static final int HALF_WIDTH = 24;

    private WhisperAudio() {}

    static float[] resample(float[] input, int length, int rate) {
        if (rate == SAMPLE_RATE) return Arrays.copyOf(input, length);
        float[] output = new float[(int) ((long) length * SAMPLE_RATE / rate)];
        // A windowed sinc removes frequencies that would fold into the speech band at 16 kHz.
        float[][] kernels = new float[PHASES][HALF_WIDTH * 2];
        double cutoff = 0.90 * Math.min(1.0, SAMPLE_RATE / (double) rate);
        for (int phase = 0; phase < PHASES; phase++) {
            float[] kernel = kernels[phase];
            double sum = 0;
            for (int tap = 0; tap < kernel.length; tap++) {
                double distance = tap - HALF_WIDTH + 1 - phase / (double) PHASES;
                double angle = Math.PI * distance;
                double sinc = distance == 0 ? cutoff : Math.sin(angle * cutoff) / angle;
                kernel[tap] = (float) (sinc * (0.5 + 0.5 * Math.cos(angle / HALF_WIDTH)));
                sum += kernel[tap];
            }
            for (int tap = 0; tap < kernel.length; tap++) kernel[tap] /= sum;
        }
        for (int i = 0; i < output.length; i++) {
            long position = (long) i * rate;
            int center = (int) (position / SAMPLE_RATE);
            float[] kernel = kernels[(int) (position % SAMPLE_RATE * PHASES / SAMPLE_RATE)];
            int first = center - HALF_WIDTH + 1;
            float sample = 0;
            for (int tap = 0; tap < kernel.length; tap++) {
                int source = Math.max(0, Math.min(first + tap, length - 1));
                sample += input[source] * kernel[tap];
            }
            output[i] = sample;
        }
        return output;
    }
}
